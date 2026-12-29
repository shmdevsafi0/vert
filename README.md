# Portail Motaqadim SHM — édition rouge

Application de gestion des rapports et des documents destinée aux chefs de la section **Motaqadim** de l'écosystème SHM. Elle fonctionne dans le navigateur, sur Netlify, et en application Android packagée avec Capacitor. Variante rouge du portail SHM : même code durci que l'édition verte Kachafa, seule l'identité change (palette, nommage, icônes, logo de section). Voir `IDENTITE-MOTAQADIM.md`.

## Sommaire

1. [Fonctionnalités](#fonctionnalités)
2. [Architecture](#architecture)
3. [Structure du dépôt](#structure-du-dépôt)
4. [Fonctionnement hors ligne](#fonctionnement-hors-ligne)
5. [Sécurité](#sécurité)
6. [Configuration](#configuration)
7. [Installation et commandes](#installation-et-commandes)
8. [Base de données](#base-de-données)
9. [Déploiement](#déploiement)
10. [Tests et vérifications](#tests-et-vérifications)

---

## Fonctionnalités

- **Tableau de bord** : compteur et activité récente des rapports, chargés en un seul appel API.
- **Rapports** : consultation, modification et suppression des rapports de cellule, avec génération de PDF.
- **Documents** : création et consultation de documents (`/nouveau-document`, `/mes-documents`).
- **Hiérarchie** : affectation des membres aux patrouilles et rôles (`/hierarchy`).
- **Compte** : consultation et modification du profil du chef connecté.
- **Inscription** : création de compte chef avec vérification par code et e-mail.
- **Stockage hors ligne** : cache de la liste des rapports, consultable sans connexion (`/sync-cache`).
- **Widget de contact** et pages « À propos » et « Contact ».

---

## Architecture

### Vue d'ensemble

```text
┌──────────────────────────┐        ┌──────────────────────────────┐
│ Navigateur / WebView     │        │ Serveur Express (API)        │
│ React 18 + Vite          │ HTTPS  │ server/index.ts              │
│ IndexedDB (cache)        │──────▶ │ Netlify Functions            │
│ Capacitor (Android)      │ /api/* │ ou Node (npm start)          │
└──────────────────────────┘        └──────────────┬───────────────┘
                                                   │ clé service role
                                                   ▼
                                   ┌──────────────────────────────┐
                                   │ Supabase : PostgreSQL, PDF   │
                                   │ Fonction Edge query-database │
                                   └──────────────────────────────┘
                                        Service externe : SMTP
```

Le navigateur ne parle **jamais** directement à Supabase : toutes les
lectures et écritures passent par `/api/*`, authentifiées par le JWT du chef
et exécutées côté serveur avec la clé service role. Il n'y a donc plus de clé
anonyme Supabase dans le bundle client.

### Frontend

- **React 18** et **TypeScript**, bâtis avec **Vite** (`vite.config.ts`, sortie dans `dist/spa`).
- **React Router 6** pour le routage ; les pages privées sont encapsulées dans `RequireAuth`.
- **Tailwind CSS** pour le style, **lucide-react** pour les icônes.
- Le point d'entrée est `client/main.tsx`, et l'arborescence des routes est dans `client/App.tsx`.
- Les appels HTTP passent par `client/lib/api.ts`, avec l'URL de base issue de `client/lib/apiConfig.ts`.
- Les PDF de documents sont générés **dans le navigateur** (`client/lib/documentRenderer.ts` : HTML → `html2canvas` → `jsPDF`).

### Backend

- **Express 5** : l'application est construite par `createServer()` dans `server/index.ts`, réutilisée par trois points d'entrée :
  - en développement, branchée comme middleware de Vite (`vite.config.ts`, plugin `express-plugin`) ;
  - en production Node, compilée par `vite.config.server.ts` vers `dist/server/node-build.mjs` ;
  - sur Netlify, une fonction par domaine dans `netlify/functions/` (adaptateur `serverless-http` dans `server/lib/netlifyFunction.ts`).
- Les routes sont montées sous `/api`. Les middlewares de sécurité sont appliqués avant elles (voir [Sécurité](#sécurité)).
- Les e-mails sont envoyés avec **Nodemailer**.
- La validation des corps de requête utilise **zod** (`server/routes/data.ts`).

### Routes API

| Préfixe | Rôle | Protection principale |
|---|---|---|
| `/api/auth` | Inscription, connexion, codes de vérification e-mail | Limiteurs de débit |
| `/api/data` | Rapports, tableau de bord, compte, hiérarchie | `requireAuth` |
| `/api/documents` | Documents créés par le chef | `requireAuth` |
| `/api/offline` | Vérification de la clé d'accès terrain | Limiteur de débit |

### Base de données et stockage

- **Supabase** (PostgreSQL) héberge les tables : chefs (`user_chefs`), rapports (`reports_achbal+baraim`), demandes en attente (`pending_registrations_bleu`), documents générés (`generated_documents`), codes de vérification (`pins`), appareils de confiance (`trusted_devices`) et hiérarchie Achbal (`users_achbal`, `patrols_bleu`, `roles`, `high_patrol_roles`).
- Le serveur accède à Supabase avec la **clé service role**, uniquement côté serveur (`server/lib/supabase.ts`), avec un délai d'attente de 5 secondes par requête.
- Les PDF des documents sont stockés dans le bucket privé `generated-documents` ; l'API renvoie des URL signées d'une heure, jamais une URL publique permanente.
- La fonction Edge `supabase/functions/query-database` est conservée ; elle dispose de son propre `README.md`.

### Application Android

- Le projet Android est généré et maintenu avec **Capacitor 7** (`capacitor.config.ts`, dossier `android/`).
- L'APK embarque le build client (`webDir: "dist/spa"`) et appelle l'API de production via `VITE_API_BASE_URL`.
- Le workflow `.github/workflows/build.yml` compile le web (typecheck + build) puis l'APK, en version debug ou signée selon la présence d'un keystore.

---

## Structure du dépôt

```text
.
├── client/                  Application React
│   ├── App.tsx              Routes de l'application
│   ├── pages/               Pages (tableau de bord, rapports, documents, compte…)
│   ├── components/          Composants (Header, Sidebar, widget de contact…)
│   ├── components/ui/       Toaster (Radix UI)
│   ├── hooks/               use-toast
│   └── lib/                 API, authentification, PDF
│       └── offline/         Cache IndexedDB des rapports, accès terrain
├── server/                  API Express
│   ├── index.ts             Création de l'application et montage des routes
│   ├── node-build.ts        Démarrage en production Node
│   ├── routes/              Une route par domaine fonctionnel
│   ├── middleware/          Authentification, sécurité
│   └── lib/                 Supabase, limiteur de débit, appareils
├── netlify/functions/       Une fonction Netlify par domaine de l'API
├── supabase/functions/      Fonction Edge query-database
├── docs/                    Documentation et scripts SQL de migration
├── android/                 Projet Android Capacitor
├── public/                  Fichiers statiques (service worker, manifeste)
└── .github/workflows/       Pipeline de build (web et APK)
```

---

## Fonctionnement hors ligne

Le cache des rapports est stocké dans **IndexedDB** (`client/lib/offline/db.ts`). Le fournisseur `OfflineSyncProvider` rafraîchit ce cache dès que le réseau revient, via `client/lib/offline/orchestrator.ts` ; `Login.tsx` déclenche une première synchronisation après connexion.

Deux mécanismes permettent d'accéder au cache hors ligne, du plus identifié au plus partagé :

| Mécanisme | Identité | Durée | Périmètre |
|---|---|---|---|
| Session JWT | Chef identifié | 12 h, ou 21 j avec « rester connecté » | Toutes les routes de l'application |
| Jeton d'appareil personnel | Chef identifié | 10 jours | Lecture du cache hors ligne |
| Accès terrain (clé d'équipe) | Aucune identité individuelle | 30 jours | Lecture du cache hors ligne |

Les jetons d'appareil et d'accès terrain ne sont **pas** acceptés par
`/api/data` : seul le JWT de session ouvre l'API. Sans réseau, l'application
affiche le cache local ; avec réseau mais sans session chef, elle redirige
vers la connexion.

---

## Sécurité

Le détail complet (audit, corrections, migrations, test de charge) est dans
[`SECURITY-HARDENING.md`](SECURITY-HARDENING.md). Synthèse :

### Authentification et sessions

- Mots de passe hachés **bcrypt** (coût 12), anciens hachages SHA-256 mis à
  niveau à la connexion, comparaisons en temps constant.
- Le code d'inscription n'existe qu'en hachage bcrypt (`SIGNUP_CODE_HASH`) ;
  la clé terrain (`FIELD_ACCESS_KEY`) est comparée en temps constant.
- JWT **HS256** avec `iss` (`qada-api`), `aud` (`shm-chefs`), `jti` et durée
  12 h / 21 j. `requireAuth` vérifie signature, expiration, émetteur,
  audience et **révocation** ; `POST /api/auth/logout` révoque le jeton côté
  serveur.
- Toutes les routes privées sont derrière `requireAuth` ; aucun en-tête ni
  paramètre client ne désigne l'utilisateur.

### Accès hors ligne

- Les jetons d'appareil ne sont stockés qu'en **hachage SHA-256** ; l'enveloppe
  signée HMAC (`DEVICE_TOKEN_SECRET`) porte l'expiration (10 jours).
- L'accès terrain repose sur un JWT HS256 signé avec
  **`FIELD_ACCESS_TOKEN_SECRET`** (secret dédié, distinct du mot de passe
  partagé), audience `qada-field-access`, émetteur `qada-api`, 30 jours.
- Ce jeton n'ouvre **aucune** route serveur : il ne déverrouille que la
  lecture du cache IndexedDB. Absence du secret ⇒ 503, pas de repli.

### Limitation de débit

`server/lib/rateLimit.ts` : compteur mémoire par défaut, store partagé
optionnel (`RATE_LIMIT_STORE=upstash`, API REST, sans dépendance npm). L'IP
provient de `x-nf-client-connection-ip` (Netlify) ou de `req.ip` (proxy de
confiance à un seul niveau) — jamais de `x-forwarded-for` brut.

| Limiteur | Portée | Seuil |
|---|---|---|
| Général `/api` | IP | 12 000 / min |
| Connexion | IP + identifiant | 10 / 15 min |
| Connexion | IP | 300 / 15 min |
| Inscription, PIN, accès terrain | IP + route | 300 / 15 min |
| Vérification PIN | E-mail | 5 / 5 min |
| Envoi d'e-mail | Destinataire | 10 / h, 5 / j, 60 s minimum |
| Clé terrain | Appareil | 10 / h |

Les seuils sont surchargeables (`RATE_LIMIT_*_MAX`) pour un camp derrière un
NAT. Sans store partagé, chaque instance a son propre compteur (limite
documentée).

### Réseau et en-têtes

- **CORS** en liste blanche stricte ; une origine inconnue reçoit **403**.
- **API** : `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`,
  CSP `default-src 'none'`, `Permissions-Policy`, HSTS (production),
  `Cache-Control: no-store`.
- **SPA** (Node et Netlify) : CSP restreinte à `self`, Supabase et Google
  Fonts, HSTS deux ans, `frame-ancestors 'self'`.
- **Corps** : 64 Ko (auth), 1 Mo (données), 21 Mo (documents uniquement).
- **Compression** gzip/brotli des réponses JSON > 1 Ko ; assets hachés
  `immutable`, `index.html` `no-cache`.
- **Service worker** : `motaqadim-shell-v1`, enregistré depuis
  `public/sw-register.js` (compatible CSP), repli hors ligne après 4 s,
  jamais de cache pour `/api` ni pour une requête `Authorization`.

### Validation et secrets

- Validation **zod** stricte (clés inconnues refusées) sur tous les corps et
  les paramètres de pagination ; identifiants de route validés par motif.
- Colonnes explicites dans les `select` (jamais `*` sur les rapports),
  pagination plafonnée, erreurs génériques (pas de schéma exposé).
- `.env.example` documente toutes les variables ; le serveur **refuse de
  démarrer** si `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` ou `JWT_SECRET`
  manque (ou si un secret fait moins de 32 caractères).
- La clé service role n'est utilisée que côté serveur ; les documents sont
  servis par URL signée d'une heure depuis un bucket privé.

### Tests de sécurité et de charge

```bash
node scripts/security-probe.mjs --base http://127.0.0.1:3000
bash scripts/loadtest/run-loadtest.sh after 200 180 30 3100
```

`scripts/loadtest/` contient le harnais (200 sessions authentifiées,
p50/p95/p99, RPS, erreurs) et un puits SMTP local pour les tests.

---

## Configuration

Les variables sont lues à l'exécution côté serveur, et au moment du build côté client (préfixe `VITE_`).

### Serveur (`process.env`)

| Variable | Rôle |
|---|---|
| `SUPABASE_URL` | URL du projet Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Clé service role, serveur uniquement |
| `JWT_SECRET` | Signature des sessions chefs (32+ caractères) |
| `DEVICE_TOKEN_SECRET` | Signature des enveloppes d'appareil |
| `FIELD_ACCESS_KEY` | Clé d'accès terrain (équipe), aussi exigée à la connexion des chefs |
| `FIELD_ACCESS_TOKEN_SECRET` | Signature des jetons terrain (obligatoire, distinct de `FIELD_ACCESS_KEY`) |
| `SIGNUP_CODE_HASH` | Hachage bcrypt du code de vérification demandé à l'inscription |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | Envoi d'e-mails |
| `CORS_ORIGIN` | Origines supplémentaires autorisées, séparées par des virgules |
| `PORT` | Port d'écoute en production (3000 par défaut) |
| `RATE_LIMIT_STORE` | `memory` (défaut) ou `upstash` |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Store partagé (si `upstash`) |
| `REPORT_WRITE_SCOPE` | `shared` (défaut) ou `owner` (autorisation par objet) |
| `HIERARCHY_WRITE_ROLES` | Rôles autorisés à modifier la hiérarchie (facultatif) |

### Client (build, `import.meta.env`)

| Variable | Rôle |
|---|---|
| `VITE_API_BASE_URL` | URL de l'API (vide sur le web, requise pour l'APK) |

Créer un fichier `.env` à la racine pour le développement local. Les variables de production sont définies dans Netlify et dans les secrets GitHub Actions.

---

## Installation et commandes

Le projet utilise **pnpm** (version fixée dans `package.json`).

```bash
corepack enable
pnpm install
```

| Commande | Effet |
|---|---|
| `pnpm dev` | Serveur de développement Vite (port 8080), API Express incluse |
| `pnpm typecheck` | Vérification TypeScript |
| `pnpm test` | Tests unitaires (Vitest) |
| `pnpm build` | Build client (`dist/spa`) et serveur (`dist/server`) |
| `pnpm start` | Lancement du serveur de production |
| `pnpm format.fix` | Formatage avec Prettier |
| `pnpm android:sync` | Build client puis synchronisation Capacitor |
| `pnpm android:open` | Ouverture du projet dans Android Studio |

---

## Base de données

Les scripts SQL de référence sont dans `docs/` :

| Fichier | Contenu |
|---|---|
| `USER_CHEFS_TABLE.sql` | Table des comptes chefs (RLS activée, accès serveur uniquement) |
| `MIGRATION_CHEF_EMAIL_PIN.sql` | Colonnes e-mail + table `pins` |
| `MIGRATION_HIERARCHY_RULES.sql` | Trigger des règles de patrouille / rôle |
| `OFFLINE_SUPABASE_MIGRATIONS.sql` | Tables de confiance d'appareil et de présence |
| `MIGRATION_BADGE_SCAN.sql`, `MIGRATION_ATTENDANCE_SCANS.sql` | Évolution du flux de présence (projet Supabase partagé) |
| `SUPABASE_SETUP.md` | Vue d'ensemble et ordre d'application |

---

## Déploiement

### Web (Netlify)

- `netlify.toml` lance `npm run build:client` et publie `dist/spa`.
- Chaque préfixe `/api` est redirigé vers sa propre fonction (table `[[redirects]]` de `netlify.toml`) : une fonction en panne n'empêche pas les autres de répondre.
- Les en-têtes de sécurité du site sont définis dans `netlify.toml`.
- Les secrets serveur sont à renseigner dans l'interface Netlify.

### Application Android (APK)

- Le workflow GitHub Actions `Build` s'exécute sur `master` et sur les pull requests.
- Le job web vérifie les types et construit le client et le serveur.
- Le job Android construit le client avec `VITE_API_BASE_URL`, synchronise Capacitor, génère le wrapper Gradle, puis produit l'APK. Il est signé si les secrets `ANDROID_KEYSTORE_*` sont présents, sinon l'APK est en version debug.
- Les secrets nécessaires sont décrits dans l'en-tête de `.github/workflows/build.yml` et dans `docs/ANDROID_BUILD.md`.

---

## Tests et vérifications

Avant chaque mise en production :

- `pnpm typecheck` et `pnpm test` passent ;
- `pnpm build` produit le client et le serveur ;
- connexion, déconnexion et accès aux pages protégées ;
- vérification du comportement sur ordinateur, tablette, mobile et dans l'APK.

---

## Documentation complémentaire

- `docs/AUTHENTICATION_SYSTEM.md` : fonctionnement de l'authentification.
- `docs/ANDROID_BUILD.md` : génération de l'APK et secrets GitHub.
- `docs/SUPABASE_SETUP.md` : mise en place de Supabase.
- `REFACTORING.md` : journal de la refonte (suppressions, correctifs, vérifications).
- `AGENTS.md` : consignes pour les agents de développement.

---

## Licence

Projet privé — **SHM**. Tous droits réservés.
