import { describe, expect, it } from "vitest";
import { normalizeEmail, sanitizeDisplayName, reserveEmailSend } from "./emailGuard";
import { consumeRateLimit, getClientIp } from "./rateLimit";
import { assertStartupEnv, assertSecretStrength, ConfigurationError } from "./env";
import { signSessionToken, isSessionTokenRevoked, revokeSessionToken } from "./sessionTokens";
import jwt from "jsonwebtoken";

describe("normalizeEmail", () => {
  it("normalise une adresse valide", () => {
    expect(normalizeEmail("  Chef.Test@Example.MA ")).toBe("chef.test@example.ma");
  });

  it("refuse les injections d'en-tête CRLF", () => {
    expect(() => normalizeEmail("chef@example.ma\r\nBcc: victime@example.ma")).toThrow();
    expect(() => normalizeEmail("chef@example.ma\nX: y")).toThrow();
    expect(() => normalizeEmail("chef@example.ma\u0000")).toThrow();
  });

  it("refuse les adresses sans domaine ou trop longues", () => {
    expect(() => normalizeEmail("pas-un-email")).toThrow();
    expect(() => normalizeEmail(`${"a".repeat(250)}@example.ma`)).toThrow();
    expect(() => normalizeEmail(42)).toThrow();
  });
});

describe("sanitizeDisplayName", () => {
  it("supprime les caractères de contrôle", () => {
    expect(sanitizeDisplayName("Yassine\r\nBcc: x")).toBe("Yassine Bcc: x");
    expect(sanitizeDisplayName(undefined)).toBe("");
  });
});

describe("garde-fous SMTP", () => {
  it("plafonne les envois vers un même destinataire", async () => {
    const email = `quota-${Date.now()}@example.ma`;
    const first = await reserveEmailSend(email);
    expect(first.allowed).toBe(true);
    // Délai minimum de 60 s entre deux envois.
    const second = await reserveEmailSend(email);
    expect(second.allowed).toBe(false);
    expect(second.reason).toBe("too-soon");
  });
});

describe("limiteur de débit", () => {
  it("autorise jusqu'au plafond puis refuse avec un Retry-After", async () => {
    const key = `spec:${Date.now()}:${Math.random()}`;
    for (let index = 0; index < 3; index += 1) {
      const result = await consumeRateLimit(key, 60_000, 3);
      expect(result.allowed).toBe(true);
    }
    const blocked = await consumeRateLimit(key, 60_000, 3);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("ne lit pas X-Forwarded-For brut (anti-usurpation d'IP)", () => {
    const ip = getClientIp({
      ip: "203.0.113.9",
      headers: { "x-forwarded-for": "1.2.3.4" } as Record<string, unknown>,
    });
    expect(ip).toBe("203.0.113.9");
  });
});

describe("configuration", () => {
  it("refuse de démarrer sans variable critique", () => {
    expect(() => assertStartupEnv({} as NodeJS.ProcessEnv)).toThrow(ConfigurationError);
  });

  it("refuse un secret trop court", () => {
    expect(() => assertSecretStrength({ JWT_SECRET: "court" } as NodeJS.ProcessEnv)).toThrow(ConfigurationError);
  });
});

describe("jetons de session", () => {
  it("signe avec émetteur, audience et jti, et peut révoquer", async () => {
    process.env.JWT_SECRET = "spec-secret-0123456789abcdef0123456789abcdef";
    const token = signSessionToken("chef-1", false);
    const payload = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ["HS256"],
      audience: "shm-chefs",
      issuer: "qada-api",
    }) as jwt.JwtPayload & { jti: string };

    expect(payload.user_id).toBe("chef-1");
    expect(payload.aud).toBe("shm-chefs");
    expect(payload.iss).toBe("qada-api");
    expect(payload.jti).toBeTruthy();
    expect(await isSessionTokenRevoked(payload.jti)).toBe(false);

    await revokeSessionToken(payload.jti, payload.exp as number);
    expect(await isSessionTokenRevoked(payload.jti)).toBe(true);
  });
});
