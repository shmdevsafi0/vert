# Système d'authentification SHM — CIN

## Vue d'ensemble

Le portail SHM utilise le **CIN (Carte Nationale d'Identité)** comme
identifiant principal, complété par le prénom et le nom pour éviter qu'un
numéro de carte seul suffise à tenter une connexion. Les mots de passe sont
hachés avec **bcrypt** côté serveur.

L'authentification ne repose **pas** sur Supabase Auth : les comptes vivent
dans la table `user_chefs` et les sessions sont des JWT signés par l'API.
Il n'y a donc pas de flux « mot de passe oublié » par e-mail : la page de
connexion invite à contacter un administrateur SHM.

## Composants

1. **Client** (`client/lib/authService.ts`)
   - `registerChef`, `loginChef`, `logoutChef`, `getCurrentChef`,
     `isChefLoggedIn`, `sendVerificationPin`, `verifyEmailPin`.
   - Conserve la session et le jeton dans `client/lib/sessionStore.ts`
     (`localStorage` sur le web, `@capacitor/preferences` sur Android).
2. **API** (`server/routes/auth.ts`, `server/routes/email.ts`)
   - `POST /api/auth/register`, `POST /api/auth/login`
   - `POST /api/auth/send-verification-pin`, `POST /api/auth/verify-email-pin`
3. **Base** — table `user_chefs` (voir `docs/USER_CHEFS_TABLE.sql`).

## Inscription

```text
1. Formulaire : nom, prénom, date de naissance (optionnelle), CIN,
   e-mail, téléphone, code PIN d'inscription, clé d'accès terrain,
   mot de passe + confirmation.
2. Le client envoie ces champs à POST /api/auth/register.
3. Le serveur vérifie :
   - champs requis, formats e-mail / date, longueurs maximales ;
   - mot de passe >= 8 caractères ;
   - SIGNUP_CODE_HASH configuré, comparaison bcrypt du code PIN ;
   - FIELD_ACCESS_KEY configurée, comparaison en temps constant ;
   - unicité du CIN et de l'e-mail (insensible à la casse).
4. Le mot de passe est haché avec bcrypt (coût 12), puis la ligne est
   insérée avec email_verified_at = NULL.
5. Le client demande l'envoi d'un PIN à 6 chiffres, puis affiche l'écran
   de confirmation.
```

## Vérification de l'e-mail

```text
1. POST /api/auth/send-verification-pin { email, firstName }
   - n'envoie un PIN qu'à un compte existant dont l'e-mail n'est pas
     encore confirmé (sinon réponse success identique, sans envoi) ;
   - stocke un PIN à 6 chiffres dans `pins` et l'envoie par SMTP.
2. POST /api/auth/verify-email-pin { email, pin }
   - PIN à usage unique, valable 5 minutes ;
   - comparaison en temps constant ;
   - sur succès, renseigne user_chefs.email_verified_at.
```

## Connexion

```text
1. POST /api/auth/login { cin, password, firstName, lastName,
                          rememberMe?, device_id?, device_label? }
2. Le serveur lit user_chefs par CIN, puis :
   - vérifie le mot de passe (bcrypt ; un ancien hachage SHA-256 est
     accepté une fois puis remplacé par bcrypt) ;
   - refuse un compte dont l'e-mail n'est pas confirmé
     (error_code = EMAIL_NOT_VERIFIED) ;
   - vérifie que prénom et nom correspondent au compte.
3. En cas de succès :
   - JWT HS256, audience `shm-chefs`, 12 h (21 jours si rememberMe) ;
   - si un device_id est fourni et DEVICE_TOKEN_SECRET configuré, émet
     aussi un jeton d'appareil de 10 jours pour la lecture hors ligne ;
   - renvoie le profil sans password_hash.
```

## Table `user_chefs`

```sql
- id (UUID)                  -- clé primaire
- cin (VARCHAR 20, UNIQUE)   -- identifiant de connexion
- first_name / last_name
- date_of_birth (DATE)
- phone
- role (member | leader | assistant | main)
- password_hash              -- bcrypt
- email (UNIQUE, lower)      -- ajouté par MIGRATION_CHEF_EMAIL_PIN.sql
- email_verified_at
- created_at / updated_at
```

## Sécurité

- Hachage bcrypt coût 12 ; migration transparente des anciens SHA-256.
- JWT signé avec `JWT_SECRET`, algorithme imposé à HS256.
- `requireAuth` vérifie signature, expiration, `user_id` et audience.
- Limiteurs de débit : 10 tentatives par identifiant / 15 min, 60 par IP /
  15 min, 40 actions sensibles par IP et par route / 15 min.
- Aucune donnée sensible dans la session locale (ni mot de passe, ni hash).
- RLS activée sur `user_chefs` ; l'accès se fait uniquement via la clé
  service role côté serveur.

## Dépannage

| Message | Cause |
|---|---|
| « رقم البطاقة الوطنية أو كلمة المرور غير صحيحة » | CIN inconnu ou mot de passe incorrect |
| « الاسم أو اللقب لا يطابق رقم البطاقة الوطنية » | Prénom/nom saisis différents du compte |
| « البريد الإلكتروني غير مؤكد » | PIN non validé ; l'application redirige vers l'écran de vérification |
| « التسجيل غير مُهيّأ على الخادم » | `SIGNUP_CODE_HASH` absent |
| « الوصول الميداني غير مُهيّأ » | `FIELD_ACCESS_KEY` absent |
