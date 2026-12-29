# Portail Motaqadim SHM — consignes de développement

Portail Motaqadim (rouge) : React 18 + TypeScript + Vite côté client, Express 5
côté API, Supabase (PostgreSQL + Storage) côté données, Capacitor pour
l'Android. Interface en arabe (RTL), code et documentation en français.

## Stack

- **Client** : React 18, React Router 6 (SPA), Vite, TailwindCSS 3,
  lucide-react, jsPDF + html2canvas pour les PDF.
- **Serveur** : Express 5, zod, bcryptjs, jsonwebtoken, Nodemailer,
  `@supabase/supabase-js` (clé service role uniquement).
- **Données** : Supabase PostgreSQL, bucket privé `generated-documents`.
- **Tests** : Vitest. **Android** : Capacitor 7.

## Structure

```text
client/                   # SPA React
├── pages/                # Pages (Index.tsx = accueil)
├── components/           # Header, Sidebar, Footer, garde d'auth…
├── components/ui/        # Toaster Radix
├── hooks/                # use-toast
└── lib/                  # api, authService, sessionStore, PDF
    └── offline/          # cache IndexedDB et accès terrain

server/                   # API Express
├── index.ts              # createServer() + montage des routes
├── app.ts                # middlewares communs (CORS, limiteurs)
├── node-build.ts         # production Node
├── routes/               # auth, email, data, documents, offlineVerify
├── middleware/           # requireAuth, sécurité
└── lib/                  # supabase, rateLimit, deviceTrust, netlify

netlify/functions/        # une fonction par domaine /api
supabase/functions/       # fonction Edge query-database
docs/                     # documentation + migrations SQL
android/                  # projet Capacitor Android
public/                   # sw.js, manifest, logos
```

## Règles d'architecture

- Le navigateur ne parle **jamais** directement à Supabase : tout passe par
  `/api`, protégé par `requireAuth`, avec la clé service role côté serveur.
- Ne jamais exposer `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`,
  `DEVICE_TOKEN_SECRET`, `FIELD_ACCESS_KEY` ni les secrets SMTP au client.
- Toute route privée doit monter `requireAuth` **et** `noStore`.
- Toute entrée utilisateur doit être validée (zod quand un schéma existe) et
  bornée en longueur.
- Les erreurs SQL brutes ne doivent pas être renvoyées au client.
- CORS : ajouter une origine via `CORS_ORIGIN`, jamais en dur.

## Commandes

```bash
pnpm dev           # Vite + API Express sur le port 8080
pnpm typecheck     # tsc --noEmit
pnpm test          # Vitest
pnpm build         # client (dist/spa) + serveur (dist/server)
pnpm start         # serveur de production Node
pnpm android:sync  # build client + cap sync android
```

## Ajouter une route API

1. Créer le handler dans `server/routes/`.
2. Le monter dans `server/index.ts` (et dans la fonction Netlify
   correspondante si elle existe).
3. Si un nouveau préfixe `/api/...` est introduit, ajouter la redirection
   dans `netlify.toml` **avant** la règle générique `/api/*`.

## Ajouter une page

1. Créer le composant dans `client/pages/`.
2. Ajouter la route dans `client/App.tsx`, au-dessus du catch-all `*`.
3. Protéger la page avec `<RequireAuth>` si elle demande une session.

## Conventions

- Alias `@/*` → `client/*` (défini dans `tsconfig.json` et `vite.config.ts`).
- UI en arabe, direction `rtl` (attribut `dir` sur `<html>`).
- Un seul client Supabase serveur : `getServerSupabase()`.
- Pas de nouvelle dépendance sans supprimer celles qui deviennent inutiles ;
  vérifier `pnpm typecheck`, `pnpm test` et `pnpm build` avant de livrer.
