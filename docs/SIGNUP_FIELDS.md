# Champs du formulaire d'inscription

Le formulaire (`client/pages/SignUp.tsx`) crée un compte chef via
`POST /api/auth/register`. Toutes les données sont stockées dans la table
`user_chefs` (voir `docs/USER_CHEFS_TABLE.sql` et
`docs/MIGRATION_CHEF_EMAIL_PIN.sql`).

## Champs

| # | Libellé (ar) | Champ API | Base | Obligatoire | Validation |
|---|---|---|---|---|---|
| 1 | اسم العائلة | `lastName` | `last_name` | Oui | non vide, ≤ 100 caractères |
| 2 | الاسم الأول | `firstName` | `first_name` | Oui | non vide, ≤ 100 caractères |
| 3 | تاريخ الميلاد | `dateOfBirth` | `date_of_birth` | Non | format `YYYY-MM-DD` |
| 4 | رقم البطاقة الوطنية (CIN) | `cin` | `cin` | Oui | non vide, ≤ 32, unique |
| 5 | البريد الإلكتروني | `email` | `email` | Oui | format e-mail, ≤ 254, unique (insensible à la casse) |
| 6 | الهاتف | `phone` | `phone` | Oui* | ≤ 32 |
| 7 | رمز PIN | `referenceCode` | — | Oui | chiffres uniquement, ≤ 12 ; comparé à `SIGNUP_CODE_HASH` |
| 8 | كلمة مرور الوصول الميداني | `fieldAccessKey` | — | Oui | comparée à `FIELD_ACCESS_KEY` |
| 9 | كلمة المرور | `password` | `password_hash` | Oui | ≥ 8 caractères, ≤ 200 |
| 10 | تأكيد كلمة المرور | `confirmPassword` | — | Oui | identique au mot de passe (validation client uniquement) |

\* Le serveur exige `phone` non vide ; le formulaire le marque comme
facultatif, mais un envoi vide est refusé par l'API. Renseignez-le.

## Validation côté client (avant l'appel API)

- champs requis non vides ;
- e-mail au format valide ;
- mot de passe ≥ 8 caractères et identique à sa confirmation ;
- code PIN et clé d'accès terrain non vides.

Un indicateur de robustesse du mot de passe s'affiche (longueur, minuscules,
majuscules, chiffres, symboles) ; il est purement informatif.

## Après l'inscription

1. Le compte est créé avec `email_verified_at = NULL`.
2. Un PIN à 6 chiffres est envoyé à l'e-mail saisi.
3. L'écran de vérification demande ce PIN (5 minutes, usage unique).
4. Après confirmation, l'utilisateur est redirigé vers `/login`.

## Erreurs fréquentes

| Message | Signification |
|---|---|
| « رقم البطاقة الوطنية هذا مسجّل مسبقاً » | CIN déjà utilisé |
| « هذا البريد الإلكتروني مستخدم بالفعل » | E-mail déjà utilisé |
| « رمز التحقق غير صحيح » | `referenceCode` ne correspond pas à `SIGNUP_CODE_HASH` |
| « كلمة مرور الوصول الميداني غير صحيحة » | `fieldAccessKey` incorrecte |
| « التسجيل غير مُهيّأ على الخادم » | `SIGNUP_CODE_HASH` absent côté serveur |
