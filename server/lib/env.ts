/**
 * Validation explicite de la configuration au démarrage.
 *
 * Principe : une variable critique absente ne doit jamais dégrader
 * silencieusement le service (pas de secret par défaut, pas de repli
 * permissif). Le serveur Node refuse de démarrer ; les routes qui dépendent
 * d'une intégration renvoient 503.
 */

export const CRITICAL_ENV = [
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "JWT_SECRET",
] as const;

export const SECURITY_ENV_HINTS: Record<string, string> = {
  SUPABASE_URL: "URL du projet Supabase (https://xxx.supabase.co)",
  SUPABASE_SERVICE_ROLE_KEY: "Clé service role Supabase (jamais exposée au client)",
  JWT_SECRET: "Secret HMAC des jetons de session chefs (32+ caractères aléatoires)",
};

export class ConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigurationError";
  }
}

/** Erreur 503 homogène quand une intégration n'est pas configurée. */
export function missingConfiguration(res: {
  status(code: number): { json(body: unknown): unknown };
}, message = "الخدمة غير مُهيّأة على الخادم"): unknown {
  return res.status(503).json({ error: message, data: null });
}

/**
 * Refuse de démarrer si une variable critique manque.
 * `NODE_ENV=test` et le mode stub de test de charge sont explicitement
 * autorisés à démarrer avec une configuration partielle, mais uniquement
 * lorsque `SUPABASE_STUB=1` est demandé nommément.
 */
export function assertStartupEnv(env: NodeJS.ProcessEnv = process.env): void {
  const missing = CRITICAL_ENV.filter((name) => !env[name]?.trim());
  if (missing.length === 0) return;

  const details = missing.map((name) => `  - ${name} (${SECURITY_ENV_HINTS[name] ?? "requis"})`).join("\n");
  throw new ConfigurationError(
    `Configuration serveur incomplète, démarrage refusé :\n${details}\n` +
      "Renseignez ces variables dans l'environnement (voir .env.example) puis relancez.",
  );
}

/** Jeton de session : longueurs minimales, refusées au démarrage. */
export function assertSecretStrength(env: NodeJS.ProcessEnv = process.env): void {
  const secret = env.JWT_SECRET?.trim();
  if (secret && secret.length < 32) {
    throw new ConfigurationError("JWT_SECRET doit contenir au moins 32 caractères.");
  }
  const deviceSecret = env.DEVICE_TOKEN_SECRET?.trim();
  if (deviceSecret && deviceSecret.length < 32) {
    throw new ConfigurationError("DEVICE_TOKEN_SECRET doit contenir au moins 32 caractères.");
  }
}

export function isLoadTestStubEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  // Le stub sert uniquement aux tests de charge locaux : il est interdit en
  // production, même si SUPABASE_STUB=1 traîne dans l'environnement par erreur.
  // Sans cette garde, le portail servirait de fausses données avec un compte
  // de test connu.
  if (env.NODE_ENV === "production") return false;
  return env.SUPABASE_STUB === "1";
}
