# بوابة الأشبال SHM — identité visuelle de section

Déclinaison **Achbal** de la base SHM durcie (React 18 + Vite + Tailwind +
Capacitor Android). Seule l'identité change : palette, nommage du portail,
vocabulaire de hiérarchie, logo de section et icônes. La logique métier, la
structure des pages, les routes API et le durcissement sécurité sont inchangés.

## Palette

| Rôle | Hex | HSL |
|---|---|---|
| Primaire | `#1E3A8A` | `224.4 64.3% 32.9%` |
| Dégradé (fin) | `#2563EB` | — |
| Accent (jaune) | `#FACC15` | `47.9 95.8% 53.1%` |
| Accent survol | `#EAB308` | — |
| Texte sur accent | `#0E1B3D` | `224 64% 15%` |
| Complémentaire (alerte / CTA secondaire) | `#F97316` | — |
| Focus ring | `#3B82F6` | `217 91% 60%` |
| Primaire mode sombre | `#60A5FA` | `213.3 93.9% 67.8%` |

Échelle de marque `brand-50 → brand-900` (variables CSS `--brand-*`) :

| Token | Hex |
|---|---|
| `--brand-50` | `#EFF6FF` |
| `--brand-100` | `#DBEAFE` |
| `--brand-200` | `#BFDBFE` |
| `--brand-300` | `#93C5FD` |
| `--brand-400` | `#60A5FA` |
| `--brand-500` | `#3B82F6` |
| `--brand-600` | `#2563EB` |
| `--brand-700` | `#1D4ED8` |
| `--brand-800` | `#1E3A8A` |
| `--brand-900` | `#172554` |

- Tokens Tailwind : `shm.blue` (`#1E3A8A`), `shm.sky` (`#2563EB`),
  `shm.gold` (`#FACC15`), `shm.amber` (`#F97316`) — plus l'échelle `brand.*`.
- Variables CSS : `--primary`, `--accent`, `--ring`, `--sidebar-primary`,
  `--sidebar-accent`, `--sidebar-ring` (+ bloc `.dark`), `--page`.
- Boutons : états `hover` / `active` (échelle + translation) / `focus-visible`
  (anneau `--brand-500`) définis pour `.btn-primary`, `.btn-secondary`,
  `.btn-accent`, `.btn-warm`, `.btn-ghost`, `.btn-danger`, `.btn-icon`.
- Android : `colorPrimary=#1E3A8A`, `colorPrimaryDark=#172554`,
  `colorAccent=#FACC15`, `ic_launcher_background=#1E3A8A`.
- Manifest / meta : `theme_color=#1E3A8A`, fond clair `#FFFFFF`.

## Nommage

| Élément | Valeur |
|---|---|
| appName / titres | `بوابة الأشبال SHM` |
| manifest `name` | `بوابة الأشبال` |
| manifest `short_name` | `الأشبال SHM` |
| package / applicationId | `com.shm.achbal` |
| Activity Java | `android/app/src/main/java/com/shm/achbal/MainActivity.java` |
| `package.json` | `shm-achbal` |
| Cache service worker | `achbal-shell-v2` |
| Open Graph | `SHM Ashbal` · `/og-image.png` |

## Vocabulaire de hiérarchie

| Générique | الأشبال |
|---|---|
| دورية / الدورية | سداسية / السداسية |
| فوج عمر الفاروق | سرب الأطلس |
| الرائد | السداسي |
| الرائد الأول | السداسي الأول |

Seuls les libellés visibles changent. Les identifiants (`patrol_id`,
`patrols`, `is_high_patrol`, `roles`, routes `/api/data/hierarchy/*`) sont
conservés. Le trigger `docs/MIGRATION_HIERARCHY_RULES.sql` et la vérification
`server/routes/data.ts` comparent le nom du rôle à `'سداسي'` : ils doivent être
mis à jour ensemble.

## Remplacer le logo et régénérer les icônes

1. Déposer le logo définitif (PNG carré, fond transparent de préférence) sur
   `public/assets/logos/achbal.png`.
2. Relancer :

```bash
python3 scripts/make_icons.py public/assets/logos/achbal.png
python3 scripts/make_icons.py public/assets/logos/achbal.png   # og-image 1200×630
```

Le script `make_icons.py` régénère :
- `public/assets/logos/achbal.png` (normalisé, 1024 px max)
- `public/favicon.ico` (16 → 64 px)
- `public/icons/icon-192.png` et `icon-512.png` (PWA / manifest)
- `android/app/src/main/res/mipmap-*/ic_launcher.png` et `ic_launcher_round.png`
- `android/app/src/main/res/mipmap-*/ic_launcher_foreground.png` +
  `values/ic_launcher_background.xml` (adaptive icons)
- `colorPrimary` / `colorPrimaryDark` dans `values/colors.xml`

Le logo fédéral `public/assets/logos/shm-safi.png` ne change jamais.

Prérequis : Pillow (`pip install Pillow`). Le script accepte aussi
`--section`, `--primary` et `--primary-dark` si la palette doit évoluer.

## Build

```bash
npm install
npm run build          # client + serveur
npm run android:sync   # build client + npx cap sync android
```

## Détail des règles couleur

Voir `work/rapport-couleurs.md` : les couleurs sémantiques (erreur rouge,
succès vert) sont conservées, seule la marque est recolorée.
