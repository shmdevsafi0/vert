-- =============================================================================
-- Portail Motaqadim (Qiadati) — durcissement base de données (RLS / privilèges)
-- À exécuter dans l'éditeur SQL Supabase, APRÈS les migrations existantes.
-- Ré-exécutable sans risque (idempotent).
--
-- Principe : l'API Express est le seul chemin d'accès. Elle utilise la clé
-- service_role, qui contourne RLS. Les rôles `anon` et `authenticated`
-- (clé anon, clé publique) n'ont donc AUCUN besoin d'accéder aux tables
-- ci-dessous. On le rend explicite :
--   1. RLS activée ;
--   2. tous les GRANT retirés à anon/authenticated/PUBLIC ;
--   3. toutes les politiques existantes supprimées, puis une politique
--      explicite de refus (USING false) pour que l'intention soit lisible
--      dans pg_policies — aucune politique `OR TRUE`.
--
-- Tables volontairement NON touchées : `reports_achbal+baraim`, `sessions`,
-- `attendance_*`, `member_profiles`, `roles`. Elles gardent leurs politiques
-- RLS propres. Les tables suffixées `_bleu` et `_achbal` sont réservées à ce
-- portail et sont protégées ci-dessous.
-- La requête d'audit en fin de fichier permet de vérifier leur état.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Tables strictement réservées au serveur Qiadati
-- -----------------------------------------------------------------------------
do $$
declare
  target text;
  policy_name text;
begin
  foreach target in array array['user_chefs', 'pins', 'trusted_devices', 'generated_documents', 'pending_registrations_bleu', 'users_achbal', 'patrols_bleu']
  loop
    -- La table peut ne pas exister dans un déploiement partiel.
    if to_regclass(format('public.%I', target)) is null then
      raise notice 'Table public.% absente, ignorée', target;
      continue;
    end if;

    execute format('alter table public.%I enable row level security', target);
    execute format('revoke all on table public.%I from anon, authenticated, public', target);

    -- Supprime toute politique permissive héritée (y compris d'anciens
    -- `OR TRUE` ou des politiques génériques ajoutées à la main).
    for policy_name in
      select pol.policyname
      from pg_policies pol
      where pol.schemaname = 'public' and pol.tablename = target
    loop
      execute format('drop policy %I on public.%I', policy_name, target);
    end loop;

    -- Politique de refus explicite : documente l'intention et garantit
    -- qu'aucun rôle client ne peut lire ou écrire, même si un GRANT était
    -- réintroduit par erreur.
    execute format(
      'create policy %I on public.%I as permissive for all to anon, authenticated using (false) with check (false)',
      target || '_deny_client_roles',
      target
    );
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 2. Propriété des rapports (optionnelle) — active REPORT_WRITE_SCOPE=owner
-- -----------------------------------------------------------------------------
-- Le modèle produit historique est « outil de cellule partagé » : tout chef
-- voit et corrige les rapports, sans colonne propriétaire. Cette colonne
-- permet d'activer une vérification par objet côté API sans casser les
-- rapports existants (created_by NULL = rapport de cellule, modifiable).
-- Une fois tous les rapports créés par l'API renseignés, passer
-- REPORT_WRITE_SCOPE=owner pour n'autoriser la modification que du sien.
alter table if exists public."reports_achbal+baraim"
  add column if not exists created_by uuid;

create index if not exists reports_achbal_baraim_created_by_idx
  on public."reports_achbal+baraim" (created_by);

-- -----------------------------------------------------------------------------
-- 3. Codes PIN : limiter la fenêtre de lecture et accélérer la recherche
-- -----------------------------------------------------------------------------
create index if not exists pins_email_unused_idx
  on public.pins (email, generated_at desc)
  where used = false;

-- Un PIN ne doit jamais rester valable indéfiniment en base : purge des
-- codes de plus de 24 h (la vérification applicative applique déjà 5 min).
delete from public.pins where generated_at < now() - interval '24 hours';

-- -----------------------------------------------------------------------------
-- 4. Stockage : le bucket des documents doit rester privé
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from storage.buckets where id = 'generated-documents') then
    update storage.buckets set public = false where id = 'generated-documents';

    -- Aucune politique de stockage pour anon/authenticated : l'API signe les
    -- URL avec la clé service_role.
    delete from storage.policies
    where bucket_id = 'generated-documents'
      and (role in ('anon', 'authenticated') or name ilike '%public%');
  else
    raise notice 'Bucket generated-documents absent (à créer côté Supabase).';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 5. Audit : à lire après exécution
-- -----------------------------------------------------------------------------
-- Tables sans RLS (doit renvoyer 0 ligne pour les tables exposées) :
--   select c.relname from pg_class c
--   join pg_namespace n on n.oid = c.relnamespace
--   where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity = false;
--
-- Politiques permissives restantes (inspecter chaque ligne) :
--   select tablename, policyname, roles, cmd, qual, with_check
--   from pg_policies where schemaname = 'public'
--   order by tablename, policyname;
--
-- Aucune politique dont qual contient 'true' ne doit exister sur une table
-- écriture/lecture client :
--   select tablename, policyname, qual from pg_policies
--   where schemaname = 'public' and (qual = 'true' or with_check = 'true');
