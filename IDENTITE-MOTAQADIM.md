# IDENTITE-MOTAQADIM.md — portail Motaqadim (rouge)

> Déclinaison strictement identitaire de la base **verte durcie**
> (`qada-kechafa-final.zip`). Même application, mêmes fonctionnalités, même
> durcissement : palette rouge/violet, nommage Motaqadim, logo de section,
> icônes, PWA et documentation. Aucune dépendance ajoutée.
>
> Date : 14 décembre 2026. Node v24.22.3, npm 11.19.1, Linux sandbox.
> Aucun accès à un projet Supabase réel, à un SMTP ni à un SDK Android :
> l'APK n'a pas été compilé (voir §9).

---

## 1. Résumé

| Élément | Valeur |
|---|---|
| Base de départ | `qada-kechafa-final.zip` (verte, durcie, 148 fichiers d'origine) |
| Référence d'identité | `work/variants/red/motaqadim-master` (ZIP Motaqadim d'origine) |
| Portail produit | **Portail Motaqadim SHM — édition rouge** |
| Primaire | `#8B0000` (`0 100% 27%`) |
| Accent complémentaire | `#4B0082` violet (`274.6 100% 25.5%`) |
| appId / applicationId | `com.shm.qada` |
| appName | `Portail SHM` |
| Package npm | `shm-motaqadim` |
| Livrable | `qada-motaqadim-rouge.zip` (187 fichiers, rapport inclus, hors `node_modules`, `dist`, `.git`) |

Aucun fichier de logique serveur, middleware, route, migration ou test n'a
été modifié, à l'exception du **libellé du log de démarrage**
(`server/node-build.ts`). Le diff complet avec la base verte est fourni §5.

---

## 2. Sources et méthode

| Rôle | Chemin |
|---|---|
| Base autoritaire (code + sécurité) | `…/files/qada-kechafa-final.zip` |
| Référence rouge (couleurs, nommage, logo) | `…/work/variants/red/motaqadim-master` |
| Invariants de sécurité | `…/files/SECURITY-HARDENING.md` |
| Méthode d'identité (bleu, couleurs non copiées) | `…/work/variants/blue/qada-achbal-main/IDENTITE-VISUELLE.md` |

Méthode : extraction du ZIP vert sur disque local (`/home/user/build/red`,
le montage S3 interdit `node_modules` et l'exécution de binaires), lecture des
valeurs exactes du ZIP rouge, transposition dans l'**architecture de la base
verte** (échelle `brand-*` + `.btn-*` avec états), puis vérification complète
et diff ciblé contre la base verte.

Le ZIP rouge est une version **antérieure** à la base verte : il ne contient
ni échelle de nuances, ni icônes PWA 192/512, ni `og-image.png`, ni service
worker `sw-register.js`, et ses composants n'utilisent pas les classes
`.btn-*`. Conformément à la consigne, les divergences d'architecture sont
tranchées en faveur de la base verte (elle contient le durcissement) ; seules
les **valeurs d'identité** du ZIP rouge ont été reprises.

---

## 3. Palette appliquée

### 3.1 Couleurs de marque

| Rôle | Hex | HSL |
|---|---|---|
| Primaire | `#8B0000` | `0 100% 27.3%` |
| Primaire survol | `#D31F1F` | `0 74.4% 47.5%` |
| Primaire pressé | `#700000` | `0 100% 22%` |
| Accent violet | `#4B0082` | `274.6 100% 25.5%` |
| Accent survol | `#6A0DAD` | `274.9 86% 36.5%` |
| Accent pressé | `#38006B` | `271.4 100% 21%` |
| Rouge sémantique (`--destructive`) | `#EF4444` | `0 84.2% 60.2%` |
| Fond de page | `#FEF6F6` | `0 80% 98%` |
| Encre | `#2B0000` | `0 100% 8.4%` |
| Ambre d'alerte (`--warm`) | `#D97706` | `32.4 94.6% 43.7%` |

### 3.2 Échelle complète `brand-50 … brand-900` (clair)

| Token | Hex | HSL |
|---|---|---|
| `brand-50` | `#FEF2F2` | `0 85.7% 97.3%` |
| `brand-100` | `#FDE2E2` | `0 87.1% 93.9%` |
| `brand-200` | `#FBC5C5` | `0 87.1% 87.8%` |
| `brand-300` | `#F79C9C` | `0 85% 79%` |
| `brand-400` | `#F26A6A` | `0 84% 68.2%` |
| `brand-500` | `#EB3B3B` | `0 81.5% 57.6%` |
| `brand-600` | `#D31F1F` | `0 74.4% 47.5%` |
| `brand-700` | `#8B0000` | `0 100% 27.3%` |
| `brand-800` | `#700000` | `0 100% 22%` |
| `brand-900` | `#4C0000` | `0 100% 14.9%` |
| `brand-ink` | `#2B0000` | `0 100% 8.4%` |

### 3.3 Mode sombre

Échelle inversée (surfaces `#170808` → `#4A1414`), primaire éclairci
`0 81% 58%` sur fond `#140707`, accent violet éclairci `274 100% 68%`,
ambre d'alerte `#F59E0B`. Les tokens shadcn (`--background`, `--card`,
`--border`, `--sidebar-*`, `--ring`) sont fournis dans le bloc `.dark`.

### 3.4 Dégradés et états

- `.shm-gradient` : `linear-gradient(90deg, #700000 0%, #8B0000 55%, #4B0082 100%)`.
- `.shm-text-gradient` : `#4C0000 → #8B0000 → #4B0082`.
- `.btn-primary` : fond `#8B0000`, survol `#D31F1F`, pressé `#700000`
  (`translateY(1px) scale(.98)`), focus `ring-2 ring-brand-500 ring-offset-2`.
- `.btn-secondary` : `#FDE2E2 → #FBC5C5 → #F79C9C`.
- `.btn-accent` : violet `#4B0082`, survol `#6A0DAD`, pressé `#38006B`.
- `.btn-ghost`, `.btn-danger`, `.btn-warm`, `.btn-icon` : états hover /
  active / focus conservés (mêmes transitions que la base verte).
- L'onde au clic `@keyframes shm-ripple` est conservée.

**Note de transparence** : le CSS minifié par Tailwind écrit
`--accent:indigo` au lieu de `--accent:#4b0082`. C'est le même octet de
couleur (`indigo` = `#4B0082`), choisi comme alias plus court par le
minifieur ; la source reste en hexadécimal.

### 3.5 Correspondance avec le ZIP rouge

| Token du ZIP rouge | Valeur d'origine | Application ici |
|---|---|---|
| `--primary` | `0 100% 27%` (#8B0000) | conservé à l'identique |
| `--primary-foreground` | `0 0% 100%` | conservé |
| `--ring` | `0 100% 27%` | conservé |
| `--accent` | `0 84.2% 60.2%` (#EF4444) | conservé comme `--destructive` (voir §8.1) |
| Dégradé | `#8B0000 → #4B0082` | conservé (accent violet) |
| `theme_color` manifest | `#dc2626` | remplacé par `#8B0000` (primaire réel) |
| `appId` / `applicationId` | `com.shm.qada` | conservé |
| `appName` | `Portail SHM` | conservé |

---

## 4. Nommage appliqué

| Élément | Valeur |
|---|---|
| `capacitor.config.ts` `appName` | `Portail SHM` |
| Android `app_name` / `title_activity_main` | `Portail SHM` |
| `package_name` / `custom_url_scheme` | `com.shm.qada` |
| Titre de page (`index.html`) | `بوابة المتقدمين SHM` |
| En-tête / pied de page | `بوابة المتقدمين` · `SHM · المتقدمون` |
| manifest `name` | `بوابة المتقدمين SHM` |
| manifest `short_name` | `المتقدمون SHM` |
| `og:site_name` | `SHM Motaqadim` |
| package npm | `shm-motaqadim` |
| Cache service worker | `motaqadim-shell-v1` |
| Activity Java | `android/app/src/main/java/com/shm/qada/MainActivity.java` |

Le nom arabe `بوابة المتقدمين` (« portail des Motaqadim ») reprend le
vocabulaire de la section ; l'`appName` natif reste `Portail SHM`, valeur
exacte du ZIP rouge. Aucun libellé de hiérarchie n'a été modifié.

---

## 5. Fichiers modifiés (diff ciblé contre la base verte)

`diff -rq` base verte ↔ arbre rouge, hors `node_modules`, `dist`, `.git` et
journaux de verrouillage : **53 entrées**, toutes identitaires.

| Fichier | Raison |
|---|---|
| `client/global.css` | échelle rouge + accent violet, tokens HSL, bloc `.dark`, dégradés, ombres, `--page`, `--destructive` |
| `tailwind.config.ts` | tokens `shm.red/maroon/purple/violet`, `accentPressed`, `accent.foreground` |
| `capacitor.config.ts` | `appId com.shm.qada`, `appName Portail SHM` |
| `package.json` | nom `shm-motaqadim` |
| `index.html` | titre, description, `theme-color`, OG/Twitter, locale |
| `public/manifest.webmanifest` | nom, short_name, description, `theme_color`, `background_color` |
| `public/sw.js` | libellé + `CACHE_VERSION` `motaqadim-shell-v1` |
| `public/favicon.ico`, `public/icons/icon-192.png`, `icon-512.png`, `public/og-image.png` | régénérés depuis le logo de section |
| `public/assets/logos/motaqadim.png` | logo de section du ZIP rouge (remplace `kachafa.png`) |
| `public/assets/logos/kachafa.png` | supprimé (logo de la section verte) |
| `client/components/Header.tsx`, `Footer.tsx`, `pages/Login.tsx`, `Index.tsx`, `Dashboard.tsx`, `About.tsx` | nom du portail, logo de section, textes de section |
| `client/lib/documentCategories.ts` | `couleur #8B0000`, `logo_url motaqadim.png` |
| `client/components/DocumentHeader.tsx` | `BRAND_COLOR #8B0000` (en-tête PDF) |
| `android/app/build.gradle` | `namespace` / `applicationId com.shm.qada` |
| `android/app/src/main/java/com/shm/qada/MainActivity.java` | paquet `com.shm.qada` (dossier renommé) |
| `android/app/src/main/res/values/strings.xml` | nom `Portail SHM`, paquet `com.shm.qada` |
| `android/app/src/main/res/values/colors.xml` | `colorPrimary #8B0000`, `colorPrimaryDark #700000`, `colorAccent #4B0082` |
| `android/app/src/main/res/values/ic_launcher_background.xml` | fond adaptatif `#8B0000` |
| `android/app/src/main/res/values/styles.xml` | commentaires de charte |
| `android/app/src/main/res/mipmap-*/ic_launcher*.png` (15 fichiers) | icônes legacy, rondes et adaptive régénérées |
| `android/app/src/main/res/drawable-nodpi/splash_logo.png` | logo de section sur le splash |
| `scripts/make_icons.py` | script de régénération (Pillow, aucune dépendance npm) |
| `README.md`, `AGENTS.md`, `docs/ANDROID_BUILD.md`, `.env.example` | nommage, chemins, identité |
| `SECURITY-HARDENING.md` | note d'en-tête : déclinaison identitaire, durcissement inchangé |
| `docs/MIGRATION_SECURITY_HARDENING.sql` | commentaire d'en-tête uniquement (aucune instruction SQL touchée) |
| `IDENTITE-VISUELLE.md` | remplacé par la fiche d'identité rouge |
| `IDENTITE-MOTAQADIM.md` | ce rapport (nouveau) |
| `server/node-build.ts` | **uniquement** le libellé du log de démarrage |

**Inchangés et vérifiés** : `server/app.ts`, `server/index.ts`,
`server/middleware/*`, `server/routes/*`, `server/lib/*`, `supabase/functions/*`,
`netlify/*`, `netlify.toml`, `.github/workflows/build.yml`, tous les tests,
toutes les migrations SQL (hors commentaire), `tsconfig.json`, `vite.config*.ts`.

---

## 6. Hiérarchie : libellés conservés et points de cohérence

Les libellés visibles **n'ont pas changé** : `دورية`, `الرائد`, `الرائد الأول`,
`فوج عمر الفاروق`. Aucune colonne, aucun identifiant de code, aucune route
d'API n'a été renommé (`patrol_id`, `is_high_patrol`, `patrols`, `roles`,
`/api/data/*`).

Points où le libellé affiché et la valeur en base **doivent rester
cohérents** — à ne pas traduire lors d'une future passe :

| Emplacement | Contrainte |
|---|---|
| `docs/MIGRATION_HIERARCHY_RULES.sql:32` | le trigger compare `assigned_role_name` à la chaîne `'رائد'` ; renommer le rôle en base sans migrer le trigger casse la règle « membre de la patrouille haute ⇒ rôle رائد » |
| `client/pages/Hierarchy.tsx:59` | sélectionne le rôle par `roles.name === "رائد"` |
| `server/routes/data.ts:274` | refuse l'affectation si `role.name !== "رائد"` |
| `server/lib/supabaseStub.ts:315` | jeu de test `{ name: "رائد" }` |
| `client/lib/documentRenderer.ts` | en-têtes PDF `هيكلة دورية`, `الرائد`, `معلومات الدورية` |

Ces chaînes sont **identiques à la base verte** : aucun risque introduit par
cette variante. Si une section devait un jour changer de vocabulaire, il
faudrait migrer les données `roles.name` et le trigger dans la même
transaction — hors périmètre ici.

---

## 7. Non-régression du durcissement

Vérifié par trois moyens indépendants.

1. **Diff ciblé** (§5) : aucun fichier de `server/` autre que le libellé de
   log n'a changé ; aucun middleware, limiteur, schéma zod, en-tête de
   sécurité, migration RLS ni test n'a été touché.
2. **Tests unitaires** : `npx vitest --run` → 3 fichiers, **17/17 tests
   passent** (normalisation e-mail/CRLF, plafond SMTP, limiteur et
   anti-`X-Forwarded-For`, refus de démarrer sans secret, JWT
   émetteur/audience/jti, adaptateur Netlify, utilitaires client).
3. **Sondes runtime** sur le serveur de production compilé :

| Garde-fou | Résultat |
|---|---|
| `JWT_SECRET` absent ⇒ refus de démarrer | **exit 1**, message de configuration |
| `JWT_SECRET` < 32 caractères ⇒ refus | **exit 1** |
| Stub de charge interdit en production (`NODE_ENV=production`) | garde vérifiée : `isLoadTestStubEnabled({NODE_ENV:'production',SUPABASE_STUB:'1'})` → **false**, contre `true` hors production ; aucun mot de passe par défaut introduit |
| JWT `alg=none` | **401** |
| JWT audience étrangère | **401** |
| JWT algorithme HS512 (hors alg épinglé) | **401** |
| CORS origine étrangère | **403** |
| Révocation `jti` + logout | code inchangé ; couvert par les tests et le diff |
| Quotas SMTP par destinataire | code inchangé (aucun fichier `server/routes/email.ts`) |
| CSP / HSTS / `frame-ancestors` / `nosniff` | émis sur SPA **et** API (2/2 en-têtes contrôlés) |
| RLS / migrations SQL | inchangées (seul un commentaire d'en-tête a changé) |

---

## 8. Vérifications exécutées

Toutes réellement exécutées le 14/12/2026 dans `/home/user/build/red`
(Node v24.22.3, npm 11.19.1).

| Commande / sonde | Résultat |
|---|---|
| `npm install` | **OK** — 370 paquets, 8 s, aucune erreur |
| `npx tsc --noEmit` | **OK** — 0 erreur (`TSC_EXIT=0`) |
| `npm run build:client` | **OK** — 1 910 modules, `dist/spa` (JS 974,30 kB / gzip 290,09 kB ; CSS 38,22 kB / gzip 7,54 kB) |
| `npm run build:server` | **OK** — `dist/server/node-build.mjs` 88,38 kB / gzip 26,69 kB |
| `npx vitest --run` | **OK** — 3 fichiers, **17/17** tests, 1,45 s |
| Serveur `NODE_ENV=production` | **démarre**, log `Portail Motaqadim server running on port 4177` |
| `GET /api/ping` | **200** `{"message":"ping"}` |
| `GET /api/data/dashboard` sans JWT | **401** `Authentication required` |
| `GET /api/inconnue` | **404** JSON `API endpoint not found` |
| `GET /dashboard` (SPA) | **200**, `theme-color` = `#8B0000` |
| `GET /api/data/reports/1' OR 1=1--` | **401** — rejeté à l'authentification, avant toute requête base |
| En-têtes SPA | CSP `default-src 'self'`, HSTS 2 ans, `frame-ancestors 'self'`, `X-Frame-Options: SAMEORIGIN` |
| En-têtes API | CSP `default-src 'none'`, HSTS 2 ans, `frame-ancestors 'none'`, `nosniff`, `X-Frame-Options: DENY` |
| `manifest.webmanifest` servi | `name` `بوابة المتقدمين SHM`, `short_name` `المتقدمون SHM`, `theme_color #8B0000`, `background_color #FEF6F6` |
| Icônes / OG / logo servis | `/icons/icon-192.png`, `/icons/icon-512.png`, `/og-image.png`, `/favicon.ico`, `/assets/logos/motaqadim.png` → **200** |
| Ancien logo `kachafa.png` | absent du build (`dist/spa` ne contient que `motaqadim.png`) |
| Refus sans `JWT_SECRET` | **exit 1** |
| Refus secret court | **exit 1** |
| Arrêt SIGTERM | propre (`HTTP server closed`) |

### 8.1 Écarts assumés par rapport au ZIP rouge

1. **Accent shadcn rouge → violet.** Le ZIP rouge définit
   `--accent: 0 84.2% 60.2%` (rouge clair) et l'utilise comme surface
   d'accent shadcn, tout en utilisant le violet `#4B0082` dans ses dégradés.
   La base verte a déjà un rôle d'accent **distinct du primaire** (lime) et
   des boutons `.btn-accent` avec états. Transposer un accent rouge clair sur
   un primaire `#8B0000` aurait rendu survol/focus quasi invisibles, contre
   l'exigence explicite du client. Choix : le violet du dégradé rouge devient
   l'accent complémentaire (`--accent`), et la valeur exacte
   `0 84.2% 60.2%` est conservée comme `--destructive` (rouge sémantique).
2. **`theme_color` du manifest** : le ZIP rouge portait `#dc2626`, incohérent
   avec son propre primaire. Aligné sur `#8B0000`.
3. **Nom arabe** : le ZIP rouge titre `بوابة القادة SHM` ; le portail est
   nommé `بوابة المتقدمين SHM` pour refléter la section, tout en conservant
   l'`appName` natif `Portail SHM` exigé. Les libellés de hiérarchie, eux,
   sont strictement inchangés.
4. **Icônes / OG / SW** : le ZIP rouge n'a ni icônes 192/512, ni
   `og-image.png`, ni `sw-register.js`. Ils sont produits ici dans
   l'architecture de la base verte.

---

## 9. Points restant à faire par un humain

1. **Compiler l'APK** : `npm run android:sync` puis `./gradlew assembleDebug`
   (ou le workflow GitHub Actions) sur une machine avec Android SDK. Le
   projet a été renommé `com.shm.qada`, mais aucun build Gradle n'a été
   exécuté ici (SDK absent).
2. **Vérifier la signature de l'application** : `applicationId` changé ⇒
   nouvelle application Play Store ; l'ancienne identité `com.shm.kachafa`
   ne peut pas être mise à jour par-dessus.
3. **Parcours visuel réel** : contrôler sur un appareil les contrastes du
   violet sur le rouge (bouton accent, focus) et le rendu du logo de section
   dans l'en-tête, le splash et le PDF.
4. **Déploiement** : renseigner `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
   `JWT_SECRET` (≥ 32 caractères), SMTP et `CORS_ORIGIN` ; ne jamais activer
   `SUPABASE_STUB` en production (la garde le refuse).
5. **Cohérence base** : si le vocabulaire de hiérarchie devait évoluer un
   jour, migrer `roles.name` **et** le trigger `MIGRATION_HIERARCHY_RULES.sql`
   ensemble (voir §6).
6. **Réseaux sociaux** : l'URL `og:image` est relative (`/og-image.png`) ;
   certains crawlers exigent une URL absolue une fois le domaine connu.

---

## 10. Limites

- Aucun test sur un projet Supabase réel, un SMTP réel, un navigateur réel ni
  un appareil Android : les vérifications sont statiques, unitaires et
  HTTP locales.
- Le ZIP rouge étant une base plus ancienne, ses composants et sa structure
  CSS n'ont pas été copiés ; seules les valeurs d'identité l'ont été. Un diff
  de rendu pixel à pixel avec le ZIP rouge n'est donc pas pertinent — la
  référence de structure est la base verte.
- Les captures d'identité (icônes, OG) sont générées à partir du PNG de
  section fourni (`1254 × 1254`) ; un logo source de meilleure définition
  améliorerait le rendu aux très grandes tailles.
- Le build client signale des chunks > 500 kB et des imports sans extension
  côté serveur : avertissements **hérités de la base verte**, non corrigés
  ici pour ne pas élargir le diff.
