# SECURITY-HARDENING.md — Qiadati / Portail des Chefs SHM

> **Note édition rouge (14/12/2026)** — ce rapport décrit le durcissement de
> la base commune. La variante Motaqadim (rouge) en est une déclinaison
> strictement identitaire : aucun fichier de logique serveur, middleware,
> route ou test n'a été modifié, hormis le libellé du log de démarrage. Voir
> `IDENTITE-MOTAQADIM.md` §5 pour la vérification de non-régression.

> Passe de durcissement **sécurité + charge + réseau** appliquée à l'arbre
> déjà refactorisé (`qada-kechafa-refactored`, 148 fichiers). Aucune
> fonctionnalité produit n'a été ajoutée ni retirée ; les quatre cibles de
> déploiement (Vite dev, Node, Netlify Functions, Capacitor) continuent de
> fonctionner, et les contrats d'API existants sont conservés (seules des
> réponses *plus strictes* apparaissent : 400/401/403/413/429/503).
>
> Date de la passe : 14 décembre 2026. Environnement : Node v24.22.3,
> npm 11.19.1, Linux sandbox, aucun accès à un projet Supabase, à un serveur
> SMTP réel ni à un SDK Android.

---

## 1. Résumé exécutif

| Axe | État avant | État après |
|---|---|---|
| RLS / privilèges base | `user_chefs` déjà assaini (passe précédente) ; `pins`, `trusted_devices`, `generated_documents` sans politique explicite ; aucun script de rollback | Migration dédiée : RLS activée, GRANT révoqués, politiques de refus explicites (`USING false`) sur les 4 tables strictement serveur, index PIN, bucket privé vérifié, script de rollback + requêtes d'audit |
| Injection SQL | Requêtes Supabase paramétrées côté Express, **mais** fonction Edge acceptant `columns`/`filters`/`order` bruts (injection PostgREST avec la clé service role) | Filtres et colonnes validés par liste blanche + refus des noms sensibles + interdiction des relations imbriquées ; pagination bornée ; messages d'erreur génériques |
| Accès direct API | Auth présente sur `/api/data`, `/api/documents` ; limiteur contournable via `X-Forwarded-For` ; corps JSON de 20 Mo partout ; CORS refusant seulement l'en-tête ; pas de révocation JWT ; pas de contrôle `iss` | Auth sur 100 % des routes privées, `iss`+`aud`+`alg` épinglés, `jti` révocable, logout serveur, validation zod stricte, limites de corps par route, CORS en refus explicite 403, CSP/HSTS/frame-ancestors/Permissions-Policy, erreurs non énumérantes |
| SMTP | Relais fermé (passe précédente), mais aucun plafond par destinataire, aucun délai minimum, transport sans timeout, messages d'erreur PIN distincts | Quota 10/h + 5/j + 60 s par destinataire, normalisation/rejet CRLF, gabarit fixe, transport à délais courts, réponses uniformes, un seul e-mail réellement envoyé par compte non vérifié |
| Rate limiting | Compteur mémoire par instance, contournable par IP forgée, plafonds trop bas pour 200 utilisateurs derrière un NAT | Interface de store partagé (mémoire par défaut, Upstash/REST en option sans dépendance npm), IP issue de `req.ip`/Netlify, plafonds calibrés (12 000/min par IP, 300 connexions/15 min par IP) |
| Secrets | Pas de `.env.example`, démarrage possible sans `JWT_SECRET` (503 par route) | `.env.example` complet, refus de démarrer (exit 1) si `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`/`JWT_SECRET` manquent ou si un secret est trop court |
| Offline / réseau | Cache de la liste des rapports, mais `fetch` sans timeout, aucun réessai, aucune file d'attente des documents créés hors ligne, SW sans délai de repli | Timeouts + backoff/jitter borné, file IndexedDB persistante pour les documents avec clé d'idempotence, reprise au retour du réseau/visibilité, annulation des requêtes obsolètes, SW v2 (repli 4 s, jamais de cache authentifié) |

**Chiffres clés**

- **23/23** sondes de sécurité passent (401, 403, 404, 413, 429, injection SQL,
  CRLF, JWT `alg=none`, audience étrangère, jeton révoqué).
- **200 utilisateurs simultanés, 3 min, sessions authentifiées** :
  25 624 requêtes, 141 req/s, **0 erreur, 0 5xx**, p50 1,32 ms / p95 5,02 ms /
  p99 11,52 ms.
- **Même scénario derrière une seule IP (NAT de camp)** : 8 423 requêtes,
  0 erreur (l'ancien réglage produisait **39 % d'échecs** et refusait
  190 connexions sur 200).
- **Payload `/api/data/reports` : 101 Ko → 3,2 Ko gzip, soit −96,8 %** de
  données transférées.
- `tsc --noEmit` : 0 erreur. `vitest` : **17/17**. Builds client et serveur :
  OK. Démarrage sans `JWT_SECRET` : refusé (exit 1). Arrêt SIGTERM : propre.

---

## 2. Failles trouvées

Classement : **C** critique (exploitation directe, impact majeur),
**H** élevée, **M** moyenne, **L** faible. « Preuve » = fichier:ligne de
l'arbre de départ, ou sortie de sonde.

| # | Grav. | Fichier : ligne (départ) | Problème | Preuve |
|---|---|---|---|---|
| 1 | **C** | `supabase/functions/query-database/index.ts:148-226` | `columns`, `order` et `filters` étaient concaténés dans le builder PostgREST sans validation. Avec la clé service role, un appelant authentifié pouvait demander une relation imbriquée (`*,user_chefs(*)`), lire des colonnes sensibles ou modifier plusieurs lignes via un filtre forgé. La liste blanche de tables ne protégeait pas de l'imbrication. | Revue de code : `query.select(columns \|\| '*')`, `query.order(column)`, `filters.split('&')` sans contrôle d'identifiant. |
| 2 | **C** | `server/routes/email.ts:60-114`, `server/middleware/security.ts:120` | `send-verification-pin` n'avait qu'un plafond global par IP (40/15 min, contournable) : aucune limite par destinataire, aucun délai minimum, aucun plafond quotidien. Un attaquant pouvait bombarder la boîte d'un chef réel dont l'e-mail n'était pas vérifié, en consommant la réputation SMTP du portail. | Revue de code ; la sonde « 2e envoi immédiat » renvoyait 202 avant correction (aucun plafond). |
| 3 | **C** | `server/routes/offlineVerify.ts:24-28` | Le jeton terrain était signé avec `FIELD_ACCESS_KEY` — un mot de passe partagé par tous les chefs — utilisé comme secret HMAC. Toute personne connaissant la clé terrain pouvait forger des jetons, et un secret humain n'a pas l'entropie d'une clé crypto. | Revue de code : `jwt.sign(..., key, ...)` avec `key = process.env.FIELD_ACCESS_KEY`. |
| 4 | **C** | `server/lib/rateLimit.ts:55-75` | `getClientIp` lisait `x-forwarded-for` **brut** avant `req.ip`. Un client appelant l'API directement (curl/Postman/mobile, sans passer par le site) changeait d'IP à chaque requête et annulait tous les limiteurs (login, PIN, inscription, terrain). | Sonde unitaire ajoutée : avec `ip=203.0.113.9` et `x-forwarded-for: 1.2.3.4`, l'ancienne fonction renvoyait `1.2.3.4` ; la nouvelle renvoie `203.0.113.9`. |
| 5 | **H** | `server/app.ts:20` | `express.json({ limit: "20mb" })` s'appliquait à **toutes** les routes, y compris `/api/auth/login` et l'envoi de PIN : 20 Mo de JSON pouvaient être bufferisés par requête anonyme (saturation mémoire / coût CPU). | Revue de code + sonde « corps > 64 ko sur login » : la limite est maintenant 64 ko et la réponse 413. |
| 6 | **H** | `server/routes/auth.ts:237`, `server/middleware/requireAuth.ts:28`, absence de route logout | Jeton valide jusqu'à expiration (12 h / 21 j) sans révocation : une déconnexion ne faisait qu'effacer la copie locale ; un jeton copié restait utilisable. | Revue de code ; sonde : après `POST /api/auth/logout`, le même jeton renvoie désormais 401. |
| 7 | **H** | `server/middleware/security.ts:42-46` | Le serveur Node n'émettait que `X-Content-Type-Options` et `Referrer-Policy`. Pas de CSP, HSTS, `frame-ancestors`, `Permissions-Policy`, `X-Frame-Options` sur les réponses de l'API ni sur la SPA (Netlify les avait, pas le serveur autonome). | `curl -I` avant : 2 en-têtes ; après : HSTS + CSP + nosniff + frame-ancestors + Permissions-Policy (sonde dédiée). |
| 8 | **H** | `server/middleware/security.ts:24-28` | Origine CORS étrangère : `cors()` se contentait d'omettre `Access-Control-Allow-Origin`. La requête atteignait quand même les handlers (utile pour un client qui ignore CORS), et rien ne la refusait explicitement. | Sonde `Origin: https://evil.example` : 200 avant, **403** après. |
| 9 | **H** | `server/routes/data.ts:124-160` | `PATCH`/`DELETE /api/data/reports/:id` exigeaient une session mais ne vérifiaient pas la propriété du rapport : tout chef pouvait modifier/supprimer n'importe quel rapport. Risque déjà signalé par `REFACTORING.md` (modèle « outil de cellule partagé », pas de colonne propriétaire). | Revue de code ; voir §4.1 pour le traitement (mode `owner` opt-in + migration). |
| 10 | **H** | `server/routes/data.ts:273-301` | Modifier son e-mail ne remettait pas `email_verified_at` à `NULL` : une adresse jamais confirmée devenait « vérifiée ». Risque résiduel n°5 de `REFACTORING.md`, non corrigé à l'époque. | Revue de code ; correction : e-mail changé ⇒ vérification invalidée. |
| 11 | **H** | `server/routes/auth.ts`, `server/routes/email.ts`, `server/routes/offlineVerify.ts` | Validation manuelle, sans schéma strict : les clés inconnues étaient ignorées, les types inattendus pouvaient atteindre la base (ex. `is_admin: true` accepté silencieusement). | Sonde « champ inconnu » : 200 avant, **400** après (schéma zod `.strict()`). |
| 12 | **H** | `server/routes/auth.ts:175-177` | CIN inconnu ⇒ réponse immédiate, sans bcrypt ; CIN connu ⇒ bcrypt (~100 ms). Le temps de réponse permettait d'énumérer les comptes. | Revue de code ; ajout d'une comparaison bcrypt factice sur compte absent. |
| 13 | **H** | `server/routes/email.ts:124-157` | `verify-email-pin` renvoyait des messages distincts selon « aucun code », « code déjà utilisé », « expiré », « incorrect » : oracle d'existence de compte / d'inscription en cours. | Revue de code ; sonde : message unique `الرمز غير صحيح أو منتهي الصلاحية`. |
| 14 | **M** | `server/routes/documents.ts:76-136` | PDF base64 décodé sans contrôle de charset ni de marqueur de fin ; `content.values/rows` sans borne ; aucune clé d'idempotence → un réessai réseau après coupure pouvait créer un doublon. | Revue de code ; payload zod borné, `%PDF-` + `%%EOF` vérifiés, `client_op_id`/`Idempotency-Key` (UUID) rendent le rejeu idempotent. |
| 15 | **M** | `server/routes/data.ts:98-109` | `select("*")` sur `reports` : toute colonne ajoutée plus tard (note interne, identifiant d'appareil) aurait fuité automatiquement. Liste non paginée (toute la table en mémoire). | Revue de code ; colonnes explicites + `limit` plafonné à 500 (défaut 200). |
| 16 | **M** | `server/routes/email.ts:25-30` | Transporteur Nodemailer créé au chargement du module, sans timeout de connexion/socket, sans plancher TLS. Un SMTP muet bloquait la requête indéfiniment. | Revue de code ; transporteur paresseux, timeouts 8 s/15 s, TLS ≥ 1.2, `Auto-Submitted`, aucune pièce jointe possible. |
| 17 | **M** | `server/app.ts:21` | `express.urlencoded({ extended: true })` acceptait des formulaires imbriqués sur toutes les routes, alors qu'aucun client n'en envoie. Surface d'attaque inutile. | Revue de code ; supprimé (JSON uniquement). |
| 18 | **M** | `server/lib/rateLimit.ts:1-53` | Limiteur strictement local au processus : sur Netlify chaque instance a son compteur ; un redémarrage remet les compteurs à zéro. | Revue de code (déjà documenté dans `REFACTORING.md`, non corrigé) ; store partagé optionnel ajouté. |
| 19 | **M** | `server/middleware/security.ts:86-123` | Plafonds calibrés pour un usage individuel : 600 req/min par IP (200 utilisateurs derrière un NAT = ~8 000 req/min) et 60 connexions/15 min par IP (un camp de 200 chefs ne pouvait pas se connecter). | Test de charge NAT avant/après : **39 % d'erreurs** et 190/200 connexions refusées avant ; 0 erreur après. |
| 20 | **M** | `client/lib/api.ts:9-25`, `client/lib/documentsApi.ts:29-43`, `client/lib/offline/*` | Aucun timeout sur `fetch` : sur un réseau qui ne répond plus, la promesse restait suspendue. Aucun réessai. Aucune file persistante : un document créé hors ligne était perdu. | Revue de code ; see §4.8. |
| 21 | **L** | `public/sw.js:82-95` | Navigation : `fetch()` sans délai de repli — un réseau lent mais non coupé laissait l'écran blanc au lieu d'afficher la coquille en cache. Les anciennes entrées n'étaient pas versionnées par type de ressource. | Revue de code ; SW v2 avec `AbortSignal.timeout(4000)`, liste de coquille étendue, `CACHE_VERSION` incrémenté. |
| 22 | **L** | `server/lib/supabase.ts:20-41` | Échec de configuration Supabase renvoyé en 500 générique par route, sans échec au démarrage : un déploiement mal configuré semblait « démarré ». | Revue de code ; `assertStartupEnv()` refuse le démarrage (exit 1) — preuve dans `loadtest-results/verification.log`. |

### Points déjà sûrs (vérifiés, non « recorrigés »)

- **Requêtes Supabase côté Express** : toutes paramétrées par le builder
  (`eq`, `ilike`, `update`, `insert`). Aucune concaténation SQL, aucun `rpc`
  brut. L'injection ne pouvait venir que de la fonction Edge (faille n°1).
- **`docs/USER_CHEFS_TABLE.sql`** : les politiques `OR TRUE` avaient déjà été
  retirées par la passe précédente ; vérifié, rien à refaire.
- **`docs/OFFLINE_SUPABASE_MIGRATIONS.sql`** : RLS activée sur les six tables,
  aucune politique permissive. Les tables sont service-role-only ; la
  migration de durcissement ajoute une politique de refus *explicite*
  uniquement sur les tables strictement Qiadati.
- **Service worker** : n'interceptait déjà ni `/api/**` ni le cross-origin.
- **Rapports** : lecture partagée conforme au produit (voir §4.1) ; ce n'est
  pas une « faille oubliée » mais un choix produit désormais commutable.
- **`/api/auth/register`** : `SIGNUP_CODE_HASH` + clé terrain vérifiés en
  temps constant, longueurs bornées (passe précédente) — conservé.

---

## 3. Corrections appliquées, axe par axe

### 3.1 Base de données / RLS

**Avant** : `user_chefs` service-role-only, mais `pins`,
`trusted_devices`, `generated_documents` sans politique explicite ; aucun
moyen de vérifier l'état réel des politiques ; bucket de stockage non vérifié.

**Après** (`docs/MIGRATION_SECURITY_HARDENING.sql`) :

- `ENABLE ROW LEVEL SECURITY` sur `user_chefs`, `pins`, `trusted_devices`,
  `generated_documents` ;
- `REVOKE ALL ... FROM anon, authenticated, public` sur ces tables ;
- suppression de **toute** politique héritée (y compris un éventuel
  `OR TRUE`) puis création d'une politique de refus explicite
  `USING (false) WITH CHECK (false)` — l'intention est lisible dans
  `pg_policies`, et aucun GRANT réintroduit par erreur ne rouvre l'accès ;
- bucket `generated-documents` forcé privé, politiques de stockage
  anon/authenticated supprimées (l'API signe les URL avec le service role,
  TTL 1 h — inchangé) ;
- index partiel `pins(email, generated_at DESC) WHERE used = false` et purge
  des PIN de plus de 24 h ;
- requêtes d'audit fournies en fin de fichier (tables sans RLS, politiques
  `qual = 'true'`).

**Choix assumé** : `reports`, `sessions`, `attendance_*`, `member_profiles`,
`users`, `patrols`, `roles` ne sont **pas** touchées : elles appartiennent au
portail membres, qui peut avoir ses propres politiques. Les révoquer ici
casserait un autre produit ; le script d'audit permet de vérifier leur état
sans le modifier.

La clé service role n'est jamais exposée au client : aucun préfixe `VITE_`,
aucun import navigateur (vérifié par recherche : `VITE_SUPABASE` absent du
code client).

### 3.2 Injections SQL

**Avant** : la fonction Edge acceptait une syntaxe PostgREST libre. Exemple
d'attaque : `{"table":"sessions","action":"select","columns":"*,user_chefs(*)"}`
ou `filters` avec une colonne forgée, le tout avec la clé service role.

**Après** (`supabase/functions/query-database/index.ts`) :

- identifiants validés par `^[a-z_][a-z0-9_]{0,62}$` **et** refus de tout nom
  correspondant à `token|secret|hash|password|pin|email|phone|cin|credential|salt` ;
- `columns` : liste simple uniquement, 40 colonnes max ; `(`, `:`, `!`,
  `select` interdits (pas de relation imbriquée) ;
- `filters` : opérateurs en liste blanche (`eq|neq|gt|lt|gte|lte|like|ilike`),
  plus de `in` construit depuis une chaîne libre, 20 filtres max, valeurs
  ≤ 500 caractères ;
- `order` : colonne validée ;
- `limit` plafonné à 500, `offset` ≥ 0, `range` toujours appliqué ;
- corps ≤ 32 Ko, JSON strict, méthodes autres que POST refusées ;
- `update`/`delete` sans filtre refusés (conservé), secret de fonction comparé
  en temps constant ;
- erreurs génériques (`Query failed`, `Internal error`) + journal côté
  fonction : plus aucun détail de schéma renvoyé.

La fonction n'est appelée par **aucun** code du dépôt (recherche
`query-database` : uniquement README + docs) : elle est conservée pour
l'outillage interne, durcie, mais son absence ne casserait pas le portail.

**Côté Express** : toutes les entrées passent par zod avant le builder ;
identifiants de route validés par motif (`[A-Za-z0-9_-]{1,64}`, UUID) ;
pagination numérique contrainte (`z.coerce.number().int()`), donc
`?limit=1;drop table` renvoie 400 (sonde).

### 3.3 Accès direct à l'API (sans passer par le site)

- **Authentification** : `requireAuth` sur 100 % des routes privées
  (`/api/data`, `/api/documents`, `/api/auth/logout`). Aucune route privée
  n'est montée sans lui (revue de `server/index.ts` et des fonctions Netlify).
- **Jeton** : HS256 épinglé, `iss = qada-api`, `aud = shm-chefs`,
  tolérance d'horloge 5 s, `jti` obligatoire, longueur ≤ 4096, révocation
  vérifiée à chaque appel (store mémoire ou Redis).
- **Autorisation par objet** : documents filtrés par `user_id` (déjà) ;
  compte filtré par `id = JWT.user_id` (déjà) ; rapports : voir §4.1 ;
  hiérarchie : restriction optionnelle par rôle (`HIERARCHY_WRITE_ROLES`).
- **Validation** : schémas zod `.strict()` sur register, login, PIN, clé
  terrain, rapports, compte, hiérarchie, documents, pagination. Les clés
  inconnues sont rejetées (400), les types inattendus aussi.
- **Limites de corps** : 64 Ko (auth), 1 Mo (données), 21 Mo (documents
  uniquement). Un dépassement renvoie 413 en JSON.
- **En-têtes** : `X-Content-Type-Options`, `X-Frame-Options: DENY`,
  `Referrer-Policy: no-referrer`, `Permissions-Policy` (géoloc/micro/caméra/
  paiement/USB), `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`,
  CSP `default-src 'none'; frame-ancestors 'none'; base-uri 'none';
  form-action 'none'`, HSTS 2 ans en production. La SPA servie par Node reçoit
  sa propre CSP (miroir de `netlify.toml`).
- **CORS** : liste blanche stricte (`CORS_ORIGIN`, `capacitor://localhost`,
  `https://localhost`, `localhost` uniquement hors production) ; origine
  inconnue ⇒ **403** avant tout handler.
- **Erreurs** : messages génériques, aucun détail de schéma, aucune PII ;
  journaux serveur limités à des codes (`23505`, `unknown`), jamais le corps
  de requête ni l'e-mail.
- **Cache** : `Cache-Control: no-store` sur tout `/api` (conservé) ; les
  assets hachés du build sont `immutable` (nouveau) ; `index.html`
  `no-cache`.
- **Anti-énumération** : login à temps constant (bcrypt factice), PIN à
  message unique, envoi d'e-mail à réponse unique.

### 3.4 SMTP

| Mesure | Avant | Après |
|---|---|---|
| Relais | PIN uniquement vers un compte existant non vérifié | conservé |
| Plafond destinataire | aucun | 10/h, 5/j, 60 s minimum entre deux envois |
| Plafond IP | 40/15 min (contournable) | 300/15 min (camp) + plafond par destinataire |
| Adresse | regex simple | normalisation, 254 car. max, rejet `\u0000-\u001f` (CRLF), domaine structuré |
| En-têtes | prénom injecté dans le HTML (échappé) | prénom assaini (contrôles supprimés, 80 car.), sujet constant, `Auto-Submitted`, `from` fixe |
| Corps | gabarit fixe | conservé, PIN numérique revérifié avant insertion |
| Transport | sans timeout | 8 s connexion/greeting, 15 s socket, TLS ≥ 1.2, pas de pool, pas de pièce jointe |
| Réponses | 500 si SMTP échoue | 202 uniforme (l'échec est journalisé, pas exposé) |
| Énumération | message PIN distincts | message unique |

Preuve : la sonde n°9 (CRLF) renvoie 400 ; les sondes n°10 à n°13 montrent
202 pour inconnu, 202 pour réel, 429 au second envoi immédiat, message unique
pour un PIN faux. Le puits SMTP de test a reçu **exactement un** message.

### 3.5 Rate limiting

- Interface `CounterStore` (`incr`, `setIfAbsent`, `get`, `set`, `del`) avec
  deux implémentations : `memory` (défaut, zéro dépendance) et `upstash`
  (API REST Redis, activée par `RATE_LIMIT_STORE=upstash` +
  `UPSTASH_REDIS_REST_URL/TOKEN`). Aucune dépendance npm ajoutée.
- Panne du store partagé ⇒ journalisation unique + repli mémoire (le service
  reste disponible, la protection reste locale) ; en revanche une
  configuration `upstash` incomplète **empêche le démarrage**.
- IP : `x-nf-client-connection-ip` (Netlify, non forgeable) sinon `req.ip`
  calculé avec `trust proxy = 1`. `x-forwarded-for` brut n'est plus lu.
- Plafonds : API 12 000/min/IP, login-ip 300/15 min, login par identifiant
  10/15 min, PIN par e-mail 5/5 min, actions sensibles 300/15 min, clé
  terrain 10/h/appareil + 300/15 min/IP. Tous surchargeables par
  `RATE_LIMIT_*_MAX` (documenté dans `.env.example`).
- **Limite connue** : sans store partagé, chaque instance Netlify/Node a son
  propre compteur. Pour une garantie multi-instance, configurer Upstash (ou
  un WAF en amont). C'est explicite dans le code et dans `.env.example`.

### 3.6 Secrets

- `.env.example` créé : toutes les variables, aucune valeur réelle, source de
  chaque secret, génération (`openssl rand -hex 32`, hash bcrypt).
- `assertStartupEnv()` + `assertSecretStrength()` : le serveur Node refuse de
  démarrer si `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` ou `JWT_SECRET`
  manque, ou si `JWT_SECRET`/`DEVICE_TOKEN_SECRET` fait moins de 32
  caractères. Preuve : sortie `Configuration serveur incomplète... exit=1`.
- Rotation documentée (voir §7) : `JWT_SECRET` (invalide toutes les sessions),
  `DEVICE_TOKEN_SECRET` (invalide la confiance hors ligne),
  `FIELD_ACCESS_KEY` + `FIELD_ACCESS_TOKEN_SECRET` (à faire ensemble),
  `SUPABASE_SERVICE_ROLE_KEY` (côté Supabase puis redéploiement),
  `SIGNUP_CODE_HASH` (nouveau code), `SMTP_PASS`.
- Aucun secret dans le ZIP, aucun dans les journaux ; `.gitignore` conservé.

### 3.7 En-têtes / CORS / compression

- Compression gzip/brotli maison (`server/middleware/compress.ts` via
  `security.ts`) : JSON > 1 Ko, `Vary: Accept-Encoding`, qualité brotli 4 /
  gzip 6, pas de recompression d'un flux, pas de compression sous 1 Ko.
- Assets hachés : `Cache-Control: public, max-age=31536000, immutable`
  (Netlify + Node) ; `index.html` et réponses API : `no-store`/`no-cache`.
- `app.set("trust proxy", 1)`, `x-powered-by` désactivé, keep-alive 65 s,
  `headersTimeout` 66 s, `requestTimeout` 30 s, arrêt propre (SIGTERM/SIGINT,
  fermeture des sockets après 10 s).

### 3.8 Offline / connexion instable

Voir §6 (optimisations) et §4.8 (fichiers). Résumé : timeouts, backoff +
jitter, file persistante idempotente, reprise, annulation, service worker v2.

---

## 4. Détails de mise en œuvre

### 4.1 Autorisation des rapports (décision produit explicite)

Le modèle historique est un outil de cellule partagé : tous les chefs voient
et corrigent les rapports, et `reports` n'a pas de colonne propriétaire.
Fermer l'écriture à l'auteur sans migration casserait une fonctionnalité
demandée. Deux modes sont donc disponibles :

| `REPORT_WRITE_SCOPE` | Comportement |
|---|---|
| `shared` (défaut) | comportement produit inchangé ; risque documenté |
| `owner` | `PATCH`/`DELETE` ajoutent `AND created_by = JWT.user_id` ; un rapport d'un autre chef renvoie 404 |

La migration ajoute `reports.created_by uuid` (nullable) + index. Les
rapports existants (`created_by IS NULL`) restent des rapports de cellule.
**Action humaine requise** : renseigner `created_by` à la création des
rapports (portail membres / import), puis basculer en `owner`. Ce point est
listé en §8.

### 4.2 Hiérarchie

`HIERARCHY_WRITE_ROLES=main,leader` (valeurs de `user_chefs.role`) restreint
les mutations à certains rôles ; non configuré = tout chef authentifié
(comportement historique). Le contrôle est fait **avant** toute lecture
d'objet, côté serveur.

### 4.3 Idempotence des documents

`POST /api/documents` accepte `client_op_id` (UUID) ou `Idempotency-Key`.
L'identifiant devient la clé primaire : un rejeu renvoie le document existant
(200) au lieu d'en créer un second ; une course entre deux rejeux est gérée
par la contrainte `23505` → relecture. Le chemin de stockage reste
`<user_id>/<uuid>.pdf`, donc aucune traversée de répertoire possible.

### 4.4 Fichiers ajoutés

| Fichier | Rôle |
|---|---|
| `server/lib/env.ts` | validation de configuration au démarrage |
| `server/lib/sessionTokens.ts` | émission/révocation JWT (`iss`, `aud`, `jti`) |
| `server/lib/emailGuard.ts` | normalisation e-mail, quotas SMTP, options transport |
| `server/lib/supabaseStub.ts` | base en mémoire, **uniquement** si `SUPABASE_STUB=1` |
| `server/routes/session.ts` | `POST /api/auth/logout` |
| `client/lib/network.ts` | timeouts, backoff+jitter, `NetworkError` |
| `client/lib/offline/outbox.ts` | file IndexedDB persistante + rejeu idempotent |
| `server/lib/security.spec.ts` | 10 tests de sécurité (e-mail, limiteurs, config, jetons) |
| `server/lib/netlify.spec.ts` | 2 tests de l'adaptateur Netlify (ping 200, données sans JWT 401) |
| `scripts/loadtest/{loadtest.mjs,run-loadtest.sh,smtp-sink.mjs}` | harnais de charge + SMTP de test |
| `scripts/security-probe.mjs` | 23 sondes de sécurité reproductibles |
| `docs/MIGRATION_SECURITY_HARDENING.sql` | migration RLS/privilèges |
| `docs/ROLLBACK_SECURITY_HARDENING.sql` | rollback |
| `.env.example` | configuration complète, sans secret |

### 4.5 Fichiers modifiés (principaux)

`server/app.ts`, `server/index.ts`, `server/node-build.ts`,
`server/middleware/{security,requireAuth}.ts`, `server/lib/{rateLimit,supabase,deviceTrust?}.ts`
(`deviceTrust` inchangé), `server/routes/{auth,email,data,documents,offlineVerify}.ts`,
`netlify/functions/api.ts`, `netlify.toml`, `supabase/functions/query-database/index.ts`,
`client/lib/{api,documentsApi}.ts`, `client/lib/offline/db.ts`,
`client/components/OfflineSyncProvider.tsx`, `client/pages/{Reports,SyncCache,NouveauDocument}.tsx`,
`public/sw.js`.

---

## 5. Migrations SQL à appliquer

1. **Ordre** : les migrations existantes d'abord
   (`USER_CHEFS_TABLE.sql`, `MIGRATION_CHEF_EMAIL_PIN.sql`,
   `OFFLINE_SUPABASE_MIGRATIONS.sql`, `MIGRATION_HIERARCHY_RULES.sql`,
   `MIGRATION_BADGE_SCAN.sql`, `MIGRATION_ATTENDANCE_SCANS.sql`), puis :
2. `docs/MIGRATION_SECURITY_HARDENING.sql`
3. Vérifications fournies en fin de fichier :
   - `select c.relname ... relrowsecurity = false` → 0 ligne pour les tables
     exposées ;
   - `select tablename, policyname, roles, cmd, qual ...` → inspecter ;
   - `select ... where qual = 'true'` → 0 ligne.
4. **Rollback** : `docs/ROLLBACK_SECURITY_HARDENING.sql`. Il retire les
   politiques de refus, l'index PIN et `created_by` (seulement s'il n'est
   jamais renseigné). Il **ne réouvre aucun accès** : RLS reste activée et les
   GRANT restent révoqués.

Aucune migration n'a pu être exécutée ici (pas de Postgres dans
l'environnement) : le SQL a été relu, il est idempotent (`if exists`,
`if not exists`, blocs `do $$`), mais **doit être validé sur une base de
recette** avant production.

---

## 6. Test de charge

### 6.1 Protocole

- Serveur : build Node de production (`dist/server/node-build.mjs`), une
  seule instance, `NODE_ENV=production`.
- Base : **stub Supabase en mémoire** (`SUPABASE_STUB=1`), 250 rapports,
  50 chefs, 60 membres. Ce choix est assumé : il mesure **Express, les
  middlewares, JWT, zod, les limiteurs, la sérialisation, la compression et
  le rendu des réponses**, pas la latence PostgreSQL. Aucun identifiant
  Supabase réel n'existe dans cet environnement.
- Chargeur : `scripts/loadtest/loadtest.mjs` (fetch natif, aucune
  dépendance), 200 utilisateurs virtuels, montée linéaire sur 30 s, durée
  180 s, pauses de lecture aléatoires (0,6–2,2 s). Machines : chargeur et
  serveur sur le **même** hôte (CPU partagé → chiffres pessimistes).
- Scénario par utilisateur : `POST /api/auth/login` (une fois, JWT) puis
  boucle `GET /api/data/dashboard` → `GET /api/data/reports` →
  `GET /api/data/reports/:id` → `GET /api/documents`, plus
  `POST /api/offline/verify-field-key` une fois par session.
- IP : chaque utilisateur virtuel porte un `X-Forwarded-For` distinct
  (cas Internet réel : 200 IP différentes). Un second passage **sans** cet
  en-tête simule 200 chefs derrière le même NAT de camp.
- Limiteurs du serveur de test relevés par `RATE_LIMIT_*_MAX` pour le
  scénario « 200 IP » (afin de mesurer la performance et non les quotas) ;
  le scénario NAT, lui, utilise les **valeurs de production**.
- Métriques : latence par endpoint (p50/p95/p99/moyenne/max), RPS, codes
  HTTP, taux d'erreur, 5xx, erreurs réseau, CPU/RSS du serveur échantillonnés
  chaque seconde via `/proc`.

Commandes exactes :

```bash
cd /home/user/build/qada2
npm run build
bash scripts/loadtest/run-loadtest.sh after 200 180 30 3100
bash scripts/loadtest/run-loadtest.sh nat-after 200 60 15 3100 --shared-ip
# arbre de départ + stub uniquement, même scénario :
cd /home/user/build/qada-base
bash scripts/loadtest/run-loadtest.sh before 200 180 30 3200
bash scripts/loadtest/run-loadtest.sh nat-before 200 60 15 3200 --shared-ip
```

### 6.2 Résultats — 200 utilisateurs, 200 IP, 3 minutes

| Métrique | Avant (arbre de départ) | Après (durci) | Écart |
|---|---|---|---|
| Requêtes | 25 546 | 25 624 | +0,3 % |
| Débit | 140,3 req/s | 141,0 req/s | +0,5 % |
| p50 | 1,08 ms | 1,32 ms | +0,24 ms |
| p95 | 2,41 ms | 5,02 ms | +2,61 ms |
| p99 | 6,60 ms | 11,52 ms | +4,92 ms |
| Erreurs | 0 (0 %) | **0 (0 %)** | = |
| 5xx | 0 | **0** | = |
| CPU serveur (moy.) | 9,7 % d'un cœur | 16,6 % | +6,9 pts |
| RSS (moy.) | 104 Mo | 139 Mo | +35 Mo |
| Payload `/api/data/reports` | 126 441 o brut | 101 177 o brut → **3 234 o gzip** | **−96,8 %** |

Détail « après » : dashboard p50 1,09 / p95 2,46 / p99 8,49 ;
reports p50 3,39 / p95 7,52 / p99 17,03 ; report-detail p50 1,08 / p95 2,42 /
p99 7,92 ; documents p50 1,03 / p95 2,56 / p99 8,51 ; login p50 4,07 /
p95 6,52 / p99 9,86 ; offline-verify p50 1,86 / p95 3,30 / p99 9,29.

**Interprétation honnête** : le durcissement coûte ~2,6 ms au p95 à
140 req/s (zod, vérification `iss`/`aud`/`jti` + lookup de révocation,
compression, parseurs par route), soit toujours < 12 ms au p99, avec zéro
erreur. En échange, le volume transféré chute de 97 % sur la liste des
rapports — c'est le gain décisif en connexion instable. Le débit est borné
par les pauses de lecture, pas par le serveur : les deux versions saturent à
un niveau bien supérieur à 200 utilisateurs.

### 6.3 Résultats — 200 utilisateurs derrière une seule IP (NAT), 60 s

| Métrique | Avant | Après |
|---|---|---|
| Requêtes | 667 | 8 423 |
| Débit | 10,8 req/s | 136,4 req/s |
| Erreurs | **260 (39,0 %)** | **0** |
| Connexions refusées | 190 / 200 (429) | 0 |
| p95 / p99 | 3,24 / 7,38 ms | 5,09 / 10,88 ms |

C'est la correction la plus opérationnelle : l'ancien plafond
`login-ip = 60/15 min` empêchait un camp entier de se connecter, et
`api = 600/min` étranglait la navigation collective. Les nouveaux plafonds
(300 connexions/15 min, 12 000 req/min) absorbent 200 utilisateurs légitimes
tout en gardant l'anti-force-brute par identifiant (10/15 min) et par
destinataire d'e-mail.

### 6.4 Goulots observés et corrections

| Goulot | Observation | Correction |
|---|---|---|
| Aucune compression | 126 Ko par liste de rapports, sur réseau mobile | gzip/brotli maison → 3,2 Ko (−96,8 %) |
| Listes non bornées | toute la table `reports` sérialisée | pagination plafonnée (200/500), colonnes explicites |
| Corps 20 Mo partout | bufferisation inutile sur login/PIN | 64 Ko / 1 Mo / 21 Mo selon la route |
| Limiteur par IP trop bas | 39 % d'échecs derrière un NAT | plafonds recalibrés + surcharge `RATE_LIMIT_*_MAX` |
| Pas de keep-alive maîtrisé | fermetures de sockets sous charge | `keepAliveTimeout 65 s`, `maxRequestsPerSocket 0` |
| Assets non cachés (Node) | revalidation à chaque visite | `immutable` 1 an sur `/assets/**` |
| Arrêt brutal | requêtes coupées au déploiement | arrêt propre SIGTERM (preuve : « HTTP server closed ») |
| Images base64 20 Mo | toujours acceptées mais **uniquement** sur `/api/documents`, bornées à 15 Mo de PDF et validées `%PDF-`/`%%EOF` | pas de nouveau stockage d'images : hors périmètre produit |

Le coût CPU de la compression est visible (9,7 → 16,6 %) mais reste très
faible à 140 req/s ; il est largement compensé par la réduction de bande
passante. Aucune réponse 5xx n'est apparue dans les quatre campagnes.

### 6.5 Ce que ce test ne prouve pas

- La latence de PostgreSQL/Supabase, des URL signées Storage et du réseau
  réel : le stub répond en mémoire. Un test sur la vraie base est **requis**
  avant de conclure sur les performances de production.
- Les performances d'un appareil Android bas de gamme (le rendu PDF
  `html2canvas` + `jsPDF` côté client n'est pas mesuré ici).
- La tenue multi-instance Netlify : le test porte sur une seule instance Node.

---

## 7. Optimisations offline et réseau

### 7.1 Service worker (`public/sw.js`, `kachafa-shell-v2`)

- **Avant** : navigation réseau d'abord sans délai de repli ; assets en
  cache d'abord ; `/api` exclu ; version `v1`.
- **Après** :
  - navigation : réseau avec `AbortSignal.timeout(4000)`, repli immédiat sur
    `/index.html` (ou `/`) en cache ; réponse de secours HTML 503 si la
    coquille n'est pas encore mise en cache ;
  - assets hachés (`/assets/**`, `/icons/**`) : cache d'abord, mise en cache
    à la volée uniquement pour les réponses `ok`, `basic`, sans `no-store` ;
  - **jamais** de mise en cache d'une requête portant `Authorization`, même
    hors `/api` ;
  - `/api/**` et cross-origin toujours laissés au réseau (les données hors
    ligne vivent dans IndexedDB, conformément au périmètre produit) ;
  - `CACHE_VERSION` incrémenté → purge des anciens caches à l'activation ;
  - installation tolérante à une ressource manquante (un logo renommé ne
    casse plus l'installation) ;
  - `message SKIP_WAITING` pour les mises à jour.

### 7.2 Couche réseau (`client/lib/network.ts`)

- Timeout explicite (20 s par défaut, 60 s pour l'envoi d'un PDF).
- `NetworkError` typée (`offline`, `timeout`, `network`) → messages clairs en
  arabe (langue de l'interface) ; journaux techniques en français.
- Backoff exponentiel **avec jitter** (0,5–1×), plafonné à 8 s ; réessai
  uniquement sur erreur réseau / 5xx ; jamais sur 4xx ; nombre de tentatives
  borné (3 pour les lectures, 2 pour l'envoi d'un document).
- `AbortController` respecté : `Reports.tsx` annule sa requête au démontage et
  arrête son rafraîchissement automatique hors ligne ; aucune mise à jour
  d'état après démontage ; pas de fuite mémoire (intervalle et écouteurs
  nettoyés).

### 7.3 File d'attente persistante (`client/lib/offline/outbox.ts`)

- IndexedDB `qada-offline` v7, store `outbox` (+ index `next_attempt_at`).
- Un document créé hors ligne (PDF généré localement) est écrit dans la file
  **avant** toute tentative réseau : fermer l'onglet ou recharger ne perd
  rien.
- Clé d'idempotence UUID générée à la création, réutilisée à chaque rejeu :
  `POST /api/documents` renvoie le document existant au lieu d'en créer un
  second.
- Rejeu déclenché par : événement `online`, retour de visibilité de l'onglet,
  montage de l'app (après 1,5 s), intervalle de secours de 5 min (certains
  navigateurs mobiles n'émettent pas `online`).
- Backoff 1 s → 60 s, 12 tentatives maximum ; un refus métier (4xx) sort
  l'élément de la boucle et le marque en erreur sans bloquer les suivants ;
  un 401/403 est également arrêté (session expirée) au lieu de boucler.
- Indicateur : `/sync-cache` affiche « مستندات في انتظار المزامنة » avec le
  nombre en attente et en erreur ; rafraîchi par l'événement
  `qada:outbox-changed`.

### 7.4 Périmètre respecté

Aucune page de détail de rapport n'est mise en cache, aucune donnée de membre
n'est stockée hors ligne (le store `members` avait déjà été supprimé en v6),
et la file ne concerne que la création de documents — exactement le périmètre
offline décidé par le client. Aucune synchronisation bidirectionnelle de
rapports n'a été ajoutée.

---

## 8. Ce qui a été délibérément laissé de côté

1. **Propriété des rapports activée par défaut** — casserait l'outil de
   cellule partagé. Fourni en mode `owner` opt-in + migration (§4.1).
2. **Rôle administrateur** — `user_chefs.role` n'a pas de sémantique de
   permission documentée ; `HIERARCHY_WRITE_ROLES` permet de restreindre sans
   inventer un modèle. Un vrai RBAC est une décision produit.
3. **Hachage des PIN** — la table `pins` est partagée avec l'application
   membres, qui lit le PIN en clair. La hacher ici casserait ce consommateur.
   Mitigé par TTL 5 min, usage unique, plafond par e-mail, message uniforme.
4. **`tsconfig` `strict: false`** — un passage en strict demanderait une
   réécriture de types hors périmètre ; les fichiers touchés sont typés
   correctement et `tsc` passe.
5. **Découpage du bundle client** (~974 Ko principal) — performance de
   démarrage, pas sécurité ; signalé comme résiduel (le build produit déjà
   des chunks séparés pour `purify`/`web`/`index.es`).
6. **Tests end-to-end navigateur** — aucun Chromium/Playwright dans
   l'environnement ; le offline est couvert par revue de code, typage et
   build, pas par un test d'exécution réel.
7. **Android** — pas de SDK Gradle ici ; aucune modification Android n'a été
   faite dans cette passe.
8. **WAF / rate limiting edge** — reste une décision d'infrastructure ; le
   store partagé optionnel couvre le besoin applicatif.

---

## 9. Ce qui reste à faire par un humain

1. **Variables d'environnement** (voir `.env.example`) sur Netlify et sur le
   serveur Node : `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`,
   `DEVICE_TOKEN_SECRET`, `FIELD_ACCESS_KEY`,
   **`FIELD_ACCESS_TOKEN_SECRET` (nouveau, obligatoire)**, `SIGNUP_CODE_HASH`,
   `SMTP_*`, `CORS_ORIGIN`. Sans `FIELD_ACCESS_TOKEN_SECRET`, l'accès terrain
   renvoie 503 (volontaire : pas de repli sur la clé partagée).
2. **Appliquer** `docs/MIGRATION_SECURITY_HARDENING.sql` sur une base de
   recette, lire les requêtes d'audit, puis sur la production. Vérifier que le
   bucket `generated-documents` existe et est privé.
3. **Décider** `REPORT_WRITE_SCOPE` et `HIERARCHY_WRITE_ROLES`, et renseigner
   `reports.created_by` si le mode `owner` est retenu.
4. **Choisir** le store de rate limiting : `memory` (mono-instance) ou
   `upstash` (multi-instance). Sur Netlify Functions, `upstash` est recommandé.
5. **Tester sur la vraie base** : login, inscription + PIN, liste/détail de
   rapports, documents (upload + URL signée), hiérarchie. Les tests unitaires
   et le stub ne remplacent pas ce passage.
6. **Rejouer le test de charge** contre un environnement de recette connecté
   à Supabase (même commande, `--base` sur l'URL de recette) pour connaître la
   latence réelle de Postgres/Storage.
7. **Tester l'APK Android** (`npm run android:sync`, `./gradlew assembleDebug`)
   et l'ouverture hors ligne après mise en cache de la coquille.
8. **Rotation des secrets** (§3.6) si l'historique Git contient encore les
   anciennes clés Supabase (déjà signalé par `REFACTORING.md`).

---

## 10. Limites de la validation

| Élément | Statut | Pourquoi |
|---|---|---|
| `tsc --noEmit` | **PASS** (exit 0) | exécuté |
| `npm run build:client` | **PASS** | exécuté (avertissement chunk > 500 Ko, informatif) |
| `npm run build:server` | **PASS** | exécuté |
| `npx vitest --run` | **PASS** 17/17 | exécuté |
| Démarrage Node prod + `/api/ping`, `/api/data` sans JWT, 404 API, SPA | **PASS** | sondes exécutées |
| CORS étranger, injection SQL, CRLF, plafond SMTP, corps 413, `alg=none`, audience, révocation | **PASS** 23/23 | `scripts/security-probe.mjs` |
| Refus de démarrer sans `JWT_SECRET` | **PASS** (exit 1) | exécuté |
| Arrêt propre SIGTERM | **PASS** | journal « HTTP server closed » |
| Test de charge 200 utilisateurs | **PASS** (0 erreur) | exécuté sur base simulée |
| PostgreSQL / RLS réels | **NON EXÉCUTÉ** | aucun projet Supabase dans l'environnement ; SQL relu, idempotent, rollback fourni |
| SMTP réel | **NON EXÉCUTÉ** | puits SMTP local uniquement (envoi/quotas/CRLF testés) |
| Navigateur réel / service worker hors ligne | **NON EXÉCUTÉ** | pas de Chromium/Playwright ; `sw.js` validé syntaxiquement (`node --check`) et relu |
| Android / Gradle | **NON EXÉCUTÉ** | pas de SDK Android |
| Fonction Edge Deno | **NON EXÉCUTÉ** | pas de runtime Deno/Supabase ; code relu, aucune référence client |

Aucun résultat de test, aucune ligne de code et aucun chiffre ci-dessus n'est
estimé ou inventé : tout provient des commandes et fichiers listés en annexe.

---

## 11. Annexe — commandes et fichiers de preuve

```bash
# Vérifications
npx tsc --noEmit                                   # exit 0
npm run build:client                               # OK
npm run build:server                               # OK, dist/server/node-build.mjs 88,15 Ko
npx vitest --run                                   # 3 fichiers, 17 tests, 17 passed

# Sondes (serveur sur :3100, base simulée, puits SMTP :2525)
node scripts/security-probe.mjs --base http://127.0.0.1:3100
# -> 23/23 sondes réussies

# Charge
bash scripts/loadtest/run-loadtest.sh after 200 180 30 3100
bash scripts/loadtest/run-loadtest.sh nat-after 200 60 15 3100 --shared-ip
```

Fichiers bruts livrés dans `loadtest/` (copie du dossier
`loadtest-results/` du projet) :

| Fichier | Contenu |
|---|---|
| `loadtest-before.json` / `.csv` | 200 utilisateurs, 200 IP, 180 s — arbre de départ |
| `loadtest-after.json` / `.csv` | même scénario — arbre durci |
| `loadtest-nat-before.json` / `.csv` | 200 utilisateurs, une IP, 60 s — avant |
| `loadtest-nat-after.json` / `.csv` | idem — après |
| `security-probe.json` / `.txt` | 23 sondes, attendu/obtenu |
| `payload-sizes.txt` | tailles brut/gzip mesurées |
| `server-before-cpu-summary.txt`, `server-after-cpu-summary.txt` | CPU/RSS moyens |
| `verification.log` | sorties tsc/build/vitest/démarrage refusé/arrêt propre |
| `server-after.log` / `server-nat-after.log` | journaux serveur des campagnes |

Reproductibilité de l'arbre « avant » : copie de
`qada-kechafa-refactored` + `server/lib/supabaseStub.ts` et les 6 lignes de
branchement `SUPABASE_STUB` dans `server/lib/supabase.ts` (aucun autre
changement), afin que les deux campagnes partagent exactement le même
scénario et les mêmes données.

---

## 12. Correctif final — isolation du mode test (14/12/2026)

Vérification du ZIP livré : la couche de base simulée (`server/lib/supabaseStub.ts`,
ajoutée pour le test de charge) était **livrée dans le code de production** et
s'activait sur un simple `SUPABASE_STUB=1`, avec un mot de passe de test **codé
en dur** (`LoadTest!2026`) pour 50 comptes `TEST0001..TEST0050`. Un
`SUPABASE_STUB=1` égaré dans l'environnement de production, ou un attaquant
capable d'écrire une variable d'environnement, aurait fait servir de fausses
données avec un identifiant connu. Gravité : **élevée**.

Corrections appliquées :

| Fichier | Avant | Après |
|---|---|---|
| `server/lib/env.ts` | `isLoadTestStubEnabled` = `SUPABASE_STUB === "1"` | renvoie toujours `false` si `NODE_ENV=production` ; le stub est donc inactivable en production, quel que soit l'environnement |
| `server/lib/supabaseStub.ts` | `process.env.LOADTEST_PASSWORD \|\| "LoadTest!2026"` | `loadTestPassword()` exige la variable et refuse un mot de passe de moins de 12 caractères ; aucune valeur par défaut dans le code |
| `scripts/loadtest/run-loadtest.sh` | mot de passe en dur | `openssl rand -base64 24`, généré à chaque campagne |
| `scripts/loadtest/loadtest.mjs` | repli sur `LoadTest!2026` | lit uniquement `LOADTEST_PASSWORD`, échoue si absent |
| `.env.example` | documentait la valeur en dur | documente la génération aléatoire et le fait que le stub est ignoré en production |

Revalidation complète après correctif (mêmes commandes que §11) :

| Vérification | Résultat |
|---|---|
| `npx tsc --noEmit` | 0 erreur |
| `npm run build:client` | OK |
| `npm run build:server` | OK |
| `npx vitest --run` | 17/17 |
| `NODE_ENV=production SUPABASE_STUB=1` sans identifiants Supabase | **démarrage refusé** avec la liste des variables manquantes — le stub n'est pas utilisé |
| Mode test local : `GET /api/ping` | 200 |
| `POST /api/auth/login` (compte de test) | 200, jeton émis |
| `GET /api/data/dashboard` avec JWT | 200 |
| `GET /api/data/reports?limit=5` avec JWT | 200 |
| `GET /api/data/reports/1' OR 1=1--` | 400 (identifiant refusé avant la base) |
| `POST /api/auth/logout` puis réutilisation du jeton | 204 puis 401 (jeton révoqué) |
