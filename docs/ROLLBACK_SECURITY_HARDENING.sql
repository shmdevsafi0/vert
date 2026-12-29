-- =============================================================================
-- Rollback de docs/MIGRATION_SECURITY_HARDENING.sql
--
-- Ce rollback ne réouvre AUCUN accès client : il retire seulement la
-- colonne et les index ajoutés, et les politiques de refus explicites. RLS
-- reste activée et les GRANT restent révoqués (état sûr par défaut). Si un
-- déploiement a réellement besoin de rendre l'accès anon/authenticated, la
-- décision doit être prise explicitement, table par table, avec une politique
-- nominative — jamais par un rollback automatique.
-- =============================================================================

do $$
declare
  target text;
begin
  foreach target in array array['user_chefs', 'pins', 'trusted_devices', 'generated_documents']
  loop
    if to_regclass(format('public.%I', target)) is null then
      continue;
    end if;
    execute format('drop policy if exists %I on public.%I', target || '_deny_client_roles', target);
  end loop;
end $$;

drop index if exists public.pins_email_unused_idx;
drop index if exists public.reports_achbal_baraim_created_by_idx;

-- Ne supprimer la colonne que si elle n'a jamais été renseignée : sinon on
-- perdrait l'information de propriété.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'reports_achbal+baraim' and column_name = 'created_by')
     and not exists (select 1 from public."reports_achbal+baraim" where created_by is not null)
  then
    alter table public."reports_achbal+baraim" drop column created_by;
  end if;
end $$;
