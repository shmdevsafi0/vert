# Mise en place de Supabase

Ce guide décrit les tables et le stockage réellement utilisés par
l'application. Les scripts SQL de référence sont dans `docs/*.sql` ; ce
document ne les duplique pas, pour éviter deux sources divergentes.

## 1. Projet Supabase

1. Créer un projet sur https://supabase.com.
2. Récupérer dans **Project Settings → API** :
   - l'URL du projet → `SUPABASE_URL` (serveur) ;
   - la clé **service_role** → `SUPABASE_SERVICE_ROLE_KEY` (serveur uniquement,
     jamais dans le client ni dans un secret de build front-end) ;
   - la clé **anon** n'est plus utilisée par cette application.

## 2. Variables d'environnement

```bash
# serveur (Netlify Functions / Node)
SUPABASE_URL=https://xxxx.supabase.co
SUPABASE_SERVICE_ROLE_KEY=...
JWT_SECRET=...
DEVICE_TOKEN_SECRET=...
FIELD_ACCESS_KEY=...
SIGNUP_CODE_HASH=...        # bcrypt du code PIN d'inscription
SMTP_HOST=...
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=...
SMTP_PASS=...
CORS_ORIGIN=https://votre-domaine

# client (build)
VITE_API_BASE_URL=          # vide sur le web, URL absolue pour l'APK
```

## 3. Tables

Ordre d'application conseillé :

| Ordre | Script | Tables |
|---|---|---|
| 1 | `USER_CHEFS_TABLE.sql` | `user_chefs` |
| 2 | `MIGRATION_CHEF_EMAIL_PIN.sql` | colonnes e-mail de `user_chefs`, `pins` |
| 3 | `OFFLINE_SUPABASE_MIGRATIONS.sql` | `trusted_devices` (+ tables de présence du projet partagé) |
| 4 | `MIGRATION_ACHBAL_TABLES.sql` | date des rapports Achbal, clés étrangères vers `patrols_bleu`, règles de hiérarchie Achbal |
| 5 | `MIGRATION_SECURITY_HARDENING.sql` | RLS des tables dédiées au serveur et index optionnel des rapports |
| — | `MIGRATION_HIERARCHY_RULES.sql` | migration historique des tables génériques ; ne pas l'exécuter pour le portail bleu |

Tables lues ou écrites par cette application :

- `user_chefs` — comptes chefs ;
- `pins` — codes de confirmation e-mail (table partagée avec l'app membres) ;
- `reports_achbal+baraim` — rapports de la catégorie bleue ;
- `generated_documents` — métadonnées des documents PDF générés ;
- `trusted_devices` — appareils de confiance hors ligne ;
- `users_achbal`, `patrols_bleu`, `roles`, `high_patrol_roles` — hiérarchie Achbal ;
- `pending_registrations_bleu` — inscriptions en attente de la catégorie bleue.

Les tables `team_access_passphrase` / `team_access_tokens` créées par
`OFFLINE_SUPABASE_MIGRATIONS.sql` ne sont plus utilisées par le code : le
mécanisme de phrase d'accès d'équipe a été retiré (voir `REFACTORING.md`).
Les tables peuvent rester en base sans effet.

## 4. Stockage

Créer un bucket **privé** nommé `generated-documents`. L'API y écrit les PDF
sous `<user_id>/<document_id>.pdf` avec la clé service role et renvoie des URL
signées d'une heure. Aucune politique publique n'est nécessaire.

## 5. RLS

- `user_chefs` : RLS activée. L'application n'accède à la table que via la
  clé service role côté serveur ; aucune politique permissive ne doit être
  ajoutée pour `anon` ou `authenticated`.
- `generated_documents`, `pins`, `trusted_devices` : accès serveur
  uniquement (service role), RLS activée sans politique publique.
- `reports_achbal+baraim` conserve ses politiques RLS existantes ; ne pas la
  rendre publique.
- Ne jamais exposer la clé service role au navigateur.

## 6. Vérification

1. `pnpm typecheck` et `pnpm test`.
2. `pnpm dev`, puis créer un compte sur `/signup` et valider le PIN reçu.
3. Vérifier dans **Table Editor** la ligne `user_chefs` et
   `email_verified_at`.
4. Se connecter, puis créer un document sur `/nouveau-document` et vérifier
   l'objet dans le bucket `generated-documents`.
