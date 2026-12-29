# Build Android (.apk) via GitHub Actions

Ce document explique comment obtenir un fichier `.apk` installable de Qada
sans installer Android Studio ni le SDK Android sur votre machine : tout se
fait sur les serveurs GitHub à chaque `git push`.

## Comment ça marche

L'application Android n'est pas une réécriture native : c'est une coquille
Capacitor qui exécute le **build web embarqué** (`webDir: "dist/spa"`) dans
une WebView. Concrètement :

- L'APK contient le bundle React compilé ; il ne charge pas le site Netlify.
  Un redéploiement web ne met donc **pas** à jour un APK déjà installé — il
  faut reconstruire l'APK pour livrer une nouvelle version.
- La logique hors ligne (cache des rapports dans IndexedDB) fonctionne à
  l'identique dans l'APK et dans un navigateur mobile.
- Reconstruire l'APK est nécessaire à chaque changement de code, d'icône, de
  nom d'application, de permission Android ou d'URL d'API.

## Étape 1 — Déployer l'API

L'APK n'a pas de backend : il faut une API déployée (Netlify Functions ou
serveur Node). Notez son URL, par exemple `https://portail-motaqadim.netlify.app`.

## Étape 2 — Configurer les secrets GitHub

Dans le dépôt : **Settings → Secrets and variables → Actions → New repository
secret**. Ajoutez :

| Secret | Valeur | Obligatoire |
|---|---|---|
| `QADA_PRODUCTION_URL` | URL absolue de l'API déployée, ex. `https://portail-motaqadim.netlify.app` | Oui — injectée dans le build sous le nom `VITE_API_BASE_URL` |

**Ne mettez jamais** `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`,
`FIELD_ACCESS_KEY` ou les identifiants SMTP dans les secrets du job
front-end : ces valeurs restent dans les variables d'environnement du serveur
(Netlify → Site settings → Environment variables). Le client n'a besoin
d'aucune clé Supabase.

### Signature de l'APK (optionnel mais recommandé)

Sans configuration supplémentaire, le workflow produit un **APK signé en mode
debug** — installable et fonctionnel pour un usage interne, mais pas
publiable sur le Play Store tel quel.

Pour une signature de production, générez un keystore localement :

```bash
keytool -genkeypair -v -keystore release.keystore -alias qada \
  -keyalg RSA -keysize 2048 -validity 10000
```

Puis ajoutez ces secrets :

| Secret | Valeur |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `base64 -i release.keystore` (ou équivalent) |
| `ANDROID_KEYSTORE_PASSWORD` | Mot de passe choisi au `keytool` |
| `ANDROID_KEY_ALIAS` | `qada` (ou l'alias choisi) |
| `ANDROID_KEY_PASSWORD` | Mot de passe de la clé |

**Conservez ce fichier `release.keystore` en lieu sûr, hors de Git.** Le
perdre signifie ne plus jamais pouvoir publier de mise à jour sous la même
identité d'application.

## Étape 3 — Pousser vers GitHub

```bash
git init                          # si ce n'est pas déjà un dépôt Git
git add .
git commit -m "Qada — build Android"
git remote add origin <url-de-votre-depot>
git push -u origin master
```

Le workflow (`.github/workflows/build.yml`) se déclenche sur push vers
`master` et sur les pull requests vers `master`.

## Étape 4 — Récupérer l'APK

1. Onglet **Actions** du dépôt GitHub.
2. Run le plus récent du workflow « Build ».
3. Attendre la fin du job **Android (.apk)** (≈5-10 minutes : SDK Android et
   Gradle se téléchargent à chaque run).
4. Section **Artifacts** : télécharger `qada-<version>.apk`.
5. Transférer le fichier sur un téléphone Android et l'ouvrir pour l'installer
   (autoriser « Installer des applications inconnues » pour la source
   utilisée).

Un build manuel est aussi possible : **Actions → Build → Run workflow**.

## Icône de l'application

Les icônes sont dans `android/app/src/main/res/mipmap-*` (et
`mipmap-anydpi-v26` pour les icônes adaptatives). Pour les remplacer :

1. Exporter le logo de section Motaqadim en PNG haute résolution (au moins 512×512), ou régénérer les icônes avec `python3 scripts/make_icons.py`.
2. Utiliser Android Studio (Image Asset Studio) ou icon.kitchen pour générer
   le jeu complet.
3. Remplacer les fichiers dans les dossiers `mipmap-*` et
   `mipmap-anydpi-v26`.

## Permissions

L'application ne demande que `INTERNET` et `ACCESS_NETWORK_STATE`. Aucune
permission caméra, stockage ou localisation n'est nécessaire. La sauvegarde
Android (`allowBackup`) est désactivée pour éviter d'exporter la session
locale.

## Limites connues

- **Pas de push notifications** : non implémenté.
- **Pas de mise à jour automatique via Play Store** : distribution manuelle
  (ou canal interne de type Firebase App Distribution, non configuré ici).
- **iOS non couvert** : cette configuration ne génère qu'un projet Android.
