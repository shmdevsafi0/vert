# REFACTORING.md — Qiadati / Portail des Chefs SHM

## Overview

This document records the refactor of `qada-kechafa-master` (156 files):
dead code removed, genuine breakage fixed, security hardened, documentation
brought back in sync. No feature was added and no user-facing route, API
contract, French/Arabic label, or deployment target was removed, except one
page that could never work (`/forgot-password`, see below).

Baseline and result:

| | Original | Refactored |
|---|---|---|
| Files (excl. `node_modules`, `dist`, `.git`) | 156 | 148 |
| Files removed | — | 10 |
| Files added | — | 2 |
| Files modified | — | 51 |
| `tsc --noEmit` | passed | passed |
| Client build | passed, **but produced a blank app without `VITE_SUPABASE_*`** | passed, app included |
| Server build | passed | passed |
| Node production start | **crashed** (`app.get("*")`) | starts, serves SPA + API |
| Vitest | 5/5 | 5/5 |

The four deployment targets remain: Vite dev middleware, Node production
build, Netlify Functions, Capacitor Android. All were exercised except the
Android Gradle build (no Android SDK in this environment).

---

## Files removed

| Path | Reason |
|---|---|
| `client/lib/supabase.ts` | Client-side Supabase client was unused after removing `/forgot-password`. It also **threw at module scope** when `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` were absent, which made the minified Vite build drop the whole application (blank page). The browser no longer talks to Supabase directly: all data goes through `/api`. |
| `client/pages/ForgotPassword.tsx` | The page called `supabase.auth.resetPasswordForEmail(...)` and redirected to `/reset-password`, a route that does not exist, for accounts that do not exist in Supabase Auth (chefs use the custom `user_chefs` + JWT flow). It was also unreachable from the UI (the login page tells users to contact an administrator). Broken and unreachable → removed. |
| `client/components/ui/sonner.tsx` | Sonner toaster was mounted but no code emitted Sonner toasts; all toasts use the Radix `use-toast` implementation. |
| `client/components/ui/tooltip.tsx` | `TooltipProvider` was mounted but no tooltip was ever rendered. |
| `components.json` | shadcn CLI config pointing at a non-existent `client/index.css`; the CLI is not used and the file had no effect on the build. |
| `.builder/rules/deploy-app.mdc` | Agent/deployment template rule left over from the starter, unrelated to this application. |
| `work/make_icons.py` | One-off script used to generate the committed PNG icons; not part of the build and not referenced anywhere. |
| `work/make_og.py` | Same, for `public/og-image.png`. |
| `work/rapport-couleurs.md` | Legacy colour report for several sibling portals, superseded by `IDENTITE-VISUELLE.md` and the actual tokens in `client/global.css`. |
| `android/app/src/main/res/xml/file_paths.xml` | FileProvider paths for a provider that was declared but never used (no share/filesystem plugin). Removed together with the provider. |

No SQL migration, no API route and no documentation file was deleted.

## Files added

| Path | Why unavoidable |
|---|---|
| `public/sw-register.js` | The service worker was registered by an **inline** `<script>` in `index.html`, which the production CSP (`script-src 'self'`) blocks. Offline app-shell loading therefore never worked on Netlify. An external same-origin classic script keeps the original intent (registration survives a React bundle error) while satisfying the CSP. |
| `REFACTORING.md` | This report, required as a deliverable and kept in the project root. |

---

## Changes per area

### Client

- `App.tsx`: removed the unused `QueryClientProvider` (no `useQuery`/`useMutation`
  anywhere), the unused `TooltipProvider`/Sonner toaster, and the
  `/forgot-password` route. Everything else (routes, guards, contact widget,
  offline sync provider) is unchanged.
- `client/lib/authService.ts`: removed the unused `supabase` import that made the
  whole client bundle depend on Supabase configuration.
- `client/lib/hierarchy.ts`: removed unused `apiRequest`/`API_BASE_URL` imports.
- `client/lib/documentsApi.ts`: stopped sending `category_code`; the server always
  sets `MUTAQADDIM_CATEGORY_CODE` itself, so the client value was ignored.
- `client/lib/pdfFile.ts`: removed `sharePdf`/`isCancel` (never called; the repo has
  no share plugin).
- `client/lib/offline/*`: trimmed the offline surface to what is actually used:
  `hasAnyOfflineAccess`, `getOrCreateDeviceId`, `storeDeviceTrust`,
  `isDeviceTrusted`, `unlockFieldAccess`, `hasFieldAccess`, cache/sync helpers.
  Removed `getOfflineAuthHeaders`, `getOfflineChefId`, `getOfflineAccessMode`,
  `getDeviceTrustExpiry`, `getDeviceTrustToken`, `clearDeviceTrust`,
  `decodeEnvelopePayloadUnsafe`, `getFieldAccessHeaders`, `clearFieldAccess`
  (all exported, none called; there is no API route that accepts those headers).
- `client/pages/Login.tsx`: removed 14 `console.log` debug lines that printed the
  entered first name, last name and CIN to the browser console.
- `client/pages/SignUp.tsx`: removed an unreachable “account created” success block
  (the `success` flag is only set on the PIN screen), and replaced the remote
  `cdn.builder.io` logo with the local `/assets/logos/shm-safi.png`.
- `client/pages/Dashboard.tsx`: wired the previously inert “view all activity”
  button to `/reports`.
- `client/pages/Reports.tsx`: the PDF download button is now only rendered when
  `pdf_url` exists (it was a silent no-op otherwise).
- `client/pages/Contact.tsx`: removed an unused `Mail` icon import and a
  `sidebarOpen` state that controlled nothing on that page.
- `client/components/Header.tsx`: removed the unused `userName` prop (all call
  sites passed a hard-coded value that the component never read).
- French/Arabic strings, layout, styles and page behaviour are otherwise
  untouched.

### Server

- `server/node-build.ts`: **fixed the Express 5 catch-all**. `app.get("*")` throws
  `PathError: Missing parameter name` at startup with path-to-regexp v8; replaced
  with a RegExp route. This is the Node production entry point, which previously
  could not boot at all.
- `server/app.ts`: `trust proxy` set to `1` (was `true`), `Cache-Control: no-store`
  applied to all `/api`, JSON parser restricted to JSON content types instead of
  `type: () => true`.
- `server/lib/supabase.ts`: the service-role client is now created once per
  process instead of on every `getServerSupabase()` call.
- `server/lib/deviceTrust.ts`: reduced to the only used path (`issueDeviceToken`
  and its signing helpers). Removed the unreachable server-side verification,
  revocation, listing and the entire shared-team-passphrase half
  (`verifyDeviceToken`, `revokeDeviceToken`, `listTrustedDevices`,
  `verifyEnvelopeSignature`, `issueOrRotateTeamPassphrase`,
  `issueTeamAccessToken`, `verifyTeamAccessToken`) — no route ever called them.
- `server/lib/rateLimit.ts`: removed the test-only `__resetRateLimitsForTests`
  (there is no test that uses it).
- `server/routes/auth.ts`: constant-time comparison for legacy SHA-256 hashes;
  explicit HS256 on sign; input length bounds and date-format validation; a
  missing `JWT_SECRET` now returns 503 instead of a “successful” login with a
  null token; duplicate CIN/e-mail on insert returns 409 instead of a raw 500.
- `server/routes/email.ts`: PIN comparison is constant-time; `send-verification-pin`
  only sends to an existing chef whose e-mail is not yet verified (it was an open
  mail relay), with an identical response either way.
- `server/routes/data.ts`: duplicate CIN/e-mail on `PATCH /account` returns 409
  instead of a generic 500.
- `server/routes/documents.ts`, `server/routes/offlineVerify.ts`: reviewed, no dead
  code or contract change (see “left alone”).
- `server/middleware/requireAuth.ts`: JWT verification restricted to HS256.

### Netlify

- `netlify.toml`: removed the `[functions] external_node_modules` list
  (`pdfkit`, `bidi-js`, `arabic-reshaper`) — none of these packages is used by any
  function, and marking absent packages external would break the esbuild bundle.
  CSP `img-src` no longer allows `cdn.builder.io` (the only remote image was
  replaced by a local asset). Redirect table and security headers otherwise
  unchanged.
- Functions themselves (`api`, `auth-login`, `auth-register`, `data`, `documents`,
  `field-access`, `send-email`) unchanged; the shared `createNetlifyHandler`
  adapter still mounts the same routers and limiters.

### Supabase edge function

- `supabase/functions/query-database/index.ts` unchanged. It already had the
  guardrails this refactor would otherwise add: table allow-list, mutating
  actions behind `X-Function-Secret` secret, refusal to update/delete without a
  filter, explicit origin allow-list. Nothing provably dead could be removed
  without changing its documented request format. Note: it is Deno code and is
  not covered by `tsc`/Vitest.

### Config / build

- `tsconfig.json`: removed the `@shared/*` alias and `shared/**/*` +
  `scripts/**/*.ts` includes (neither directory exists).
- `vite.config.ts`, `vite.config.server.ts`: removed the `@shared` alias and
  `./shared` from the dev `fs.allow`; server config uses `import.meta.dirname`
  instead of the deprecated `__dirname` pattern.
- `package.json`: removed 16 unused dependencies (list below).
- `pnpm-lock.yaml`: regenerated with the project's pinned pnpm 10.14.0.
- `.github/workflows/build.yml`: removed build-time secrets that no longer exist
  (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_MEMBERS_PORTAL_URL`,
  `VITE_BADGE_ENCRYPTION_KEY`) and comments referencing non-existent files
  (`shared/badgeToken.ts`, `client/lib/offline/syncQueue.ts`). Only
  `QADA_PRODUCTION_URL` (→ `VITE_API_BASE_URL`) is still injected into the APK
  build.
- `.npmrc`, `postcss.config.js`, `tailwind.config.ts`, `capacitor.config.ts`
  unchanged.

### Android / PWA

- `AndroidManifest.xml`: removed the `CAMERA` permission and camera `uses-feature`
  (no QR scanning exists in the web app), removed the unused FileProvider, and set
  `allowBackup="false"` so the WebView's session/JWT is not included in cloud or
  ADB backups.
- `MainActivity.java`: reduced to a plain `BridgeActivity` (the camera runtime
  permission + `WebChromeClient` plumbing existed only for the removed QR scanner).
- `android/app/build.gradle`: removed the explicit `androidx.activity` dependency
  that existed only for the camera permission launcher.
- `capacitor.build.gradle` / `capacitor.settings.gradle`: removed the
  `:capacitor-app` project, since `@capacitor/app` was unused and removed.
- PWA: `public/sw.js` unchanged (its caching logic was already correct); the only
  change is how it is registered (`public/sw-register.js`, see above).

### Docs

- `README.md`: rewritten to match reality — no browser→Supabase direct access, no
  `VITE_SUPABASE_*`, client-side PDF generation (not PDFKit), actual folder tree,
  actual DB tables, corrected offline/security claims, Node start fixed, SQL file
  list.
- `docs/AUTHENTICATION_SYSTEM.md`: replaced the stale description (Supabase Auth,
  client-side SHA-256, `chef_profiles`, non-existent fields) with the real
  bcrypt + custom JWT + `user_chefs` flow, including the email PIN step and the
  absence of a self-service password reset.
- `docs/SIGNUP_FIELDS.md`: replaced invented fields (`CAN`, role select,
  `chef_profiles`) with the fields the form and API actually use.
- `docs/SUPABASE_SETUP.md`: replaced invented `chef_profiles`/`members` DDL with
  the real tables, storage bucket, RLS posture and migration order.
- `docs/USER_CHEFS_TABLE.sql`: removed the `OR TRUE` permissive RLS policies and
  made the trigger creation idempotent.
- `docs/ANDROID_BUILD.md`: corrected “the APK loads the deployed site” (it embeds
  the build), the secrets table (only `QADA_PRODUCTION_URL` is needed), the branch
  name, icon paths and permissions.
- `AGENTS.md`: replaced the “Fusion Starter” template text with project-specific
  conventions and rules.
- `IDENTITE-VISUELLE.md` left as-is (still accurate for the green palette).

---

## Security fixes

| # | What was wrong | What it is now | Why |
|---|---|---|---|
| 1 | **Production CSP blocked the service worker.** `index.html` registered `/sw.js` from an inline script while `netlify.toml` sets `script-src 'self'` (no `unsafe-inline`). Offline app-shell loading silently never worked on Netlify. | Registration moved to `public/sw-register.js`, loaded with `<script src defer>`; CSP unchanged and still strict. | Restores the intended offline behaviour without weakening the CSP (the alternative, adding `unsafe-inline`, would have widened XSS surface). |
| 2 | **Rate limits could be bypassed by header spoofing.** `app.set("trust proxy", true)` trusts every hop, and `getClientIp` prefers `X-Forwarded-For`; a direct client could rotate fake IPs. | `trust proxy` set to `1`. Netlify's `x-nf-client-connection-ip` still takes precedence; self-hosted Node uses the real socket address. | Keeps the per-IP limiters meaningful. |
| 3 | **CORS allowed `http://localhost` in production.** Any locally served page could call the API with a stolen token. | `http://localhost` is only added when `NODE_ENV !== "production"`. Capacitor origins (`capacitor://localhost`, `https://localhost`) remain allowed. | Same-origin web app and APK keep working; arbitrary local origins no longer do. |
| 4 | **Auth responses were cacheable.** Login/register/PIN responses carried a JWT or account data with no `Cache-Control`. | `Cache-Control: no-store` is applied to all `/api` responses in `createBaseApp`. | Prevents browser/proxy caching of tokens and personal data. |
| 5 | **Permissive RLS in the migration.** `USER_CHEFS_TABLE.sql` created policies `USING (auth.uid()::text = id::text OR TRUE)`, i.e. every row readable/writable with the anon key. | The policies are dropped explicitly (`DROP POLICY IF EXISTS`) and no permissive policy replaces them; the table is service-role-only, matching the code. | The `OR TRUE` made RLS decorative. Existing deployments get the fix by re-running the file. |
| 6 | **Non-constant-time secret comparisons.** Legacy SHA-256 password check and the e-mail PIN check used `===`/`!==`. | Both use `crypto.timingSafeEqual` with a length check. | Removes timing side channels on credential comparison. |
| 7 | **JWT algorithm not pinned on verification.** `jwt.verify(token, secret)` accepted any algorithm the library allows. | `algorithms: ["HS256"]` on verify and `algorithm: "HS256"` on sign. | Prevents algorithm-confusion classes of attack and makes the contract explicit. |
| 8 | **`send-verification-pin` was an open mail relay.** It generated and e-mailed a PIN to any address supplied, 40 times per 15 min per IP. | It first looks up `user_chefs` by e-mail; if no account exists or it is already verified, it returns the same `{success:true}` without sending anything. | Stops using the portal's SMTP reputation to spam arbitrary addresses, without enabling account enumeration. |
| 9 | **Android backups and camera permission.** `allowBackup="true"` let the WebView's `localStorage` session be included in cloud/ADB backups; `CAMERA` was requested although nothing scans QR codes. | `allowBackup="false"`, no `CAMERA` permission, FileProvider removed, camera plumbing removed. | Least privilege and no exfiltration of a long-lived JWT through device backups. |
| 10 | **Silent login without `JWT_SECRET`.** Login returned success with `token: null`, leaving the user in a session that immediately failed. | Missing secret returns 503 with an explicit Arabic error; signing failures return 500. | Avoids a misleading “logged in” state that cannot authenticate any API call. |
| 11 | **Unbounded registration/login inputs.** Very long strings reached Postgres and produced 500s (and unnecessary work). | Length caps aligned with the columns, plus `YYYY-MM-DD` validation for the birth date. | Input validation with the stack already present, no new library. |
| 12 | **Duplicate-account errors leaked raw DB messages.** `error?.message` from Supabase was returned to the client. | Duplicate CIN/e-mail returns a controlled 409 message; other insert errors are logged and return a generic 400. | Avoids leaking schema/constraint details. |

Note on item 1 and the blank build: the original client build also *dropped the
entire app* when Supabase env vars were absent (see “Bugs” #2), so the offline
shell was doubly broken. Both causes are fixed.

---

## Bugs found and fixed

1. **Node production server crashed on startup.** `server/node-build.ts` used
   `app.get("*")`; Express 5 / path-to-regexp v8 rejects `"*"` with
   `PathError: Missing parameter name at index 1`. Confirmed by running
   `node dist/server/node-build.mjs` before the fix (exit 1) and after (boots,
   `/api/ping` 200, `/dashboard` 200).
2. **Client production build was blank without Supabase env vars.** The unused
   `client/lib/supabase.ts` threw at module scope when `VITE_SUPABASE_URL` /
   `VITE_SUPABASE_ANON_KEY` were unset. Vite/Rolldown constant-folded that throw
   and the minified bundle contained only React internals — no router, no pages.
   Proof: building the original source with the two env vars produced a 1.28 MB
   bundle containing the app; without them, a 302 KB bundle with zero app
   strings. Removing the module/import fixes it. Netlify does not need those
   variables any more, so this was a realistic production failure.
3. **Service worker never registered in production** (CSP, see security #1).
4. **Inert “view all activity” button** on the dashboard: no `onClick`. Now
   navigates to `/reports`.
5. **PDF download button did nothing** for reports without `pdf_url`. Now hidden.
6. **Login leaked PII to the console**: 14 debug `console.log` calls printed
   names and CIN on every attempt. Removed.
7. **Unreachable success block** in the sign-up form (`success` can only become
   true on the separate PIN screen). Removed.
8. **Dead contact-page sidebar state** and unused `Mail` import. Removed.
9. **Unused `userName` prop** on `Header` (hard-coded strings at every call site,
   never read). Removed.
10. **Unused imports** in `authService.ts`, `hierarchy.ts` (would fail a
    `noUnusedLocals` build) and `documentsApi.ts`. Removed.
11. **Duplicate error paths** for unique violations returned 500; now 409.
12. **Node `JWT_SECRET` absence** produced a non-functional session (see security
    #10).

---

## Dependencies

### Removed (16)

| Package | Why |
|---|---|
| `@capacitor/app` | Never imported; only referenced by the checked-in Gradle plugin list. |
| `@google/generative-ai` | Never imported. |
| `arabic-reshaper` | Never imported (PDF text is rendered as HTML, not shaped server-side). |
| `bidi-js` | Never imported. |
| `pdfkit` | Never imported; server-side PDF generation does not exist. Also removed from Netlify `external_node_modules`. |
| `qr-scanner` | Never imported; no scan UI exists. |
| `qrcode` | Never imported. |
| `@radix-ui/react-tooltip` | Only used by the unused tooltip component. |
| `@tanstack/react-query` | Provider was mounted but no query/mutation was ever used. |
| `@tailwindcss/typography` | Not referenced in `tailwind.config.ts`; no `prose` classes. |
| `@swc/core` | Not imported by the Vite/React toolchain in use; removed from `pnpm-workspace.yaml` build approvals too. |
| `next-themes` | Only used by the removed Sonner wrapper. |
| `sonner` | No Sonner toast was ever emitted. |
| `tsx` | No script invokes it. |
| `@types/pdfkit` | Types for a removed package. |
| `@types/qrcode` | Types for a removed package. |

### Kept, and why

- `@capacitor/android`, `@capacitor/core`, `@capacitor/preferences`, `@capacitor/cli` — native shell + session storage.
- `@supabase/supabase-js` — server-side data access (service role), still used by every data route.
- `ws` — required as the realtime transport passed to `createClient` in `server/lib/supabase.ts`.
- `express`, `cors`, `serverless-http`, `dotenv`, `zod`, `bcryptjs`, `jsonwebtoken`, `nodemailer` — API stack.
- `html2canvas`, `jspdf` — client-side PDF generation for documents.
- `react`, `react-dom`, `react-router-dom`, `lucide-react`, `clsx`, `tailwind-merge`, `tailwindcss`, `tailwindcss-animate`, `class-variance-authority`, `@radix-ui/react-toast` — UI.
- `vite`, `@vitejs/plugin-react`, `typescript`, `vitest`, `prettier`, `postcss`, `autoprefixer` and the `@types/*` for packages still used — tooling.

---

## What was deliberately left alone

- **Report edit/delete authorization.** `PATCH`/`DELETE /api/data/reports/:id`
  require a chef session but do not filter by owner. `reports` has no owner
  column in the code and the portal is a shared cell tool (the dashboard and list
  show every report), so adding an owner check would change the product’s access
  model. Flagged as a residual risk for the product owner.
- **Hierarchy mutations.** Any authenticated chef can reassign any member. There
  is no role/permission model in `user_chefs` or the JWT, so enforcing “admin
  only” would require a new authorization design (not a refactor). Flagged below.
- **In-memory rate limiting.** Kept as-is; on Netlify each warm instance has its
  own counter. A central limiter/WAF is an infrastructure decision, already
  documented in `server/lib/rateLimit.ts`.
- **Offline device-trust threat model.** The client checks a locally stored
  expiry; a user with device access could extend it. This is explicitly the
  accepted trade-off documented in `client/lib/offline/deviceTrust.ts`; offline
  trust only reads an already-downloaded cache and never authorizes API access.
- **Plaintext e-mail PIN in the shared `pins` table.** The table belongs to the
  sibling member app; hashing the PIN here would break that consumer. Mitigated
  by 5-minute TTL, single use and a per-e-mail limiter.
- **`reports` PATCH whitelist.** It intentionally excludes participant counts and
  evaluation columns even though `ReportView` displays them; widening it would be
  a feature change.
- **`tsconfig` `strict: false` / `noUnusedLocals: false`.** Turning strict mode on
  would require broad type changes unrelated to dead-code removal; instead the
  code was checked once with `noUnusedLocals`/`noUnusedParameters` (clean) and
  the existing settings were preserved to avoid churn.
- **Single large client chunk (~969 KB minified).** Route-level lazy loading
  would be a performance change, not a cleanup; noted as residual.
- **Supabase edge function and SQL migrations.** Reviewed, unchanged except the
  RLS fix in `USER_CHEFS_TABLE.sql`.
- **French/Arabic UI copy, routes, API shapes, status codes** (except the new 409
  cases above and removed broken page) — unchanged.

---

## Verification results

Environment: Node **v24.22.3**, npm **11.19.1**, pnpm **10.14.0**, Linux sandbox.
The project was copied to local disk (`/home/user/build/final`) and installed
from the refactored `package.json` (no leftovers from the original
`node_modules`).

| Command | Result |
|---|---|
| `npm install --no-audit --no-fund` (clean tree) | **PASS** — 371 packages, 6 s |
| `npx tsc --noEmit` | **PASS** — exit 0, no diagnostics |
| `npm run build:client` (`vite build`) | **PASS** — exit 0, 2014 modules; `dist/spa` written (main JS 968.57 kB / 287.99 kB gzip; CSS 38.18 kB). Warning: chunk > 500 kB (informational). |
| `npm run build:server` (`vite build --config vite.config.server.ts`) | **PASS** — exit 0; `dist/server/node-build.mjs` 46.80 kB |
| `npx vitest --run` | **PASS** — 1 file, 5 tests |
| `node dist/server/node-build.mjs` + curl | **PASS** — `/api/ping` 200, `/api/data/account` 401, `/api/nope` 404, `/dashboard` 200 (SPA) |
| `vite --port 5199` + curl | **PASS** — `/api/ping` 200, `/login` 200 (dev middleware + SPA) |
| Netlify adapter smoke (temporary Vitest file, then deleted) | **PASS** — `netlify/functions/api` → 200, `netlify/functions/data` → 401 |
| CORS negative check (`Origin: https://evil.example`) | **PASS** — no `Access-Control-Allow-Origin` header |
| Android Gradle build | **NOT RUN** — no Android SDK/Gradle in this environment (environmental, see below) |
| End-to-end Supabase flows (login, register, PIN, documents, hierarchy) | **NOT RUN** — no Supabase project/credentials in this environment (environmental) |

Additional checks:

- Client build **without** `VITE_SUPABASE_*`: PASS and app present (previously
  blank — see Bugs #2).
- `tsc` with `noUnusedLocals`/`noUnusedParameters` over `client`, `server`,
  `netlify`: no unused imports/locals.
- Original vs refactored bundle with the same env: original required Supabase
  env vars to include the app (1.28 MB); refactored does not and is smaller
  (≈1.14 MB across chunks), because the Supabase browser client is gone.

Environmental limitations (honest, not “passed”):

- **Android APK**: `npx cap sync android` and Gradle were not executed; the
  Android changes are limited to manifest/MainActivity/Gradle plugin removal and
  were reviewed by hand. Run `.github/workflows/build.yml` or a local
  `pnpm android:sync && cd android && ./gradlew assembleDebug` to confirm.
- **Supabase runtime**: routes that touch the database cannot be exercised
  without `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` and a seeded schema. The
  handlers were type-checked and the unauthenticated/validation paths were
  smoke-tested (401/400/503).
- **SMTP**: no mail was sent.

---

## Residual risks / what still needs a human

1. **Environment variables** must be set on Netlify/Node:
   `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`,
   `DEVICE_TOKEN_SECRET`, `FIELD_ACCESS_KEY`, `SIGNUP_CODE_HASH`, `SMTP_*`,
   and `CORS_ORIGIN`. Missing `JWT_SECRET` now fails loudly (503); missing
   Supabase config returns a generic 500 on data routes.
2. **Database migrations**: run `docs/USER_CHEFS_TABLE.sql` (or just its two
   `DROP POLICY` statements) on existing databases to remove the `OR TRUE` RLS
   policies. Verify the `generated-documents` bucket exists and is private.
3. **Rotation**: `.gitignore` states that real Supabase keys were once committed;
   if that history still exists, rotate those keys. The refactor cannot do this.
4. **Domain model gaps** (not refactorable without product decisions):
   report edit/delete and hierarchy changes are available to any authenticated
   chef; there is no admin role. Consider an `is_admin` claim/column and route
   guards.
5. **Account e-mail change** via `PATCH /api/data/account` does not reset
   `email_verified_at`, so a changed address is treated as verified. It is not a
   login identifier, but it should be re-verified if e-mail becomes security
   relevant.
6. **Rate limiting** is per process (documented); put a WAF/central limiter in
   front of Netlify Functions if strict enforcement is required.
7. **Bundle size**: the document generator pulls `jspdf` + `html2canvas` into the
   main chunk. Lazy-load `/nouveau-document` and `/mes-documents` if startup
   time on low-end Android devices matters.
8. **Android build** must be run once in CI/host with the SDK to confirm the
   removed camera/FileProvider/plugin entries do not affect the generated
   Capacitor project (`cap sync` will regenerate `capacitor.settings.gradle` and
   `capacitor.build.gradle` anyway).
9. **Service worker versioning**: `public/sw.js` was not changed, so
   `CACHE_VERSION` did not need a bump. If the shell file list changes later,
   bump it (documented in the file).
