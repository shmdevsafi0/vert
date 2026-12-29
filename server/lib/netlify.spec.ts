import { afterEach, describe, expect, it, vi } from "vitest";
import { createNetlifyHandler } from "./netlifyFunction";
// Les fonctions Netlify ne sont pas dans `tsconfig.include`, mais elles sont
// compilées par vitest : ce test vérifie que l'adaptateur serverless-http
// monte bien les mêmes middlewares que le serveur Node.
import { handler } from "../../netlify/functions/api";
import { handler as dataHandler } from "../../netlify/functions/data";

type LambdaEvent = {
  httpMethod: string;
  path: string;
  headers: Record<string, string>;
  body: string | null;
  isBase64Encoded: boolean;
};

function event(path: string, httpMethod = "GET"): LambdaEvent {
  return { httpMethod, path, headers: { host: "localhost" }, body: null, isBase64Encoded: false };
}

describe("origines de l'API", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("accepte les origines configurées et refuse les autres", async () => {
    vi.stubEnv("CORS_ORIGIN", "https://preview.test,https://existing.test");
    const api = createNetlifyHandler((app) => {
      app.post("/api/test-origin", (_req, res) => res.sendStatus(204));
    });

    for (const origin of ["https://preview.test", "https://existing.test"]) {
      const request = event("/api/test-origin", "POST");
      request.headers.origin = origin;
      const response = (await api(request, {})) as { statusCode: number; headers: Record<string, string> };
      expect(response.statusCode).toBe(204);
      expect(response.headers["access-control-allow-origin"]).toBe(origin);
    }

    const request = event("/api/test-origin", "POST");
    request.headers.origin = "https://foreign.test";
    const response = (await api(request, {})) as { statusCode: number; headers: Record<string, string> };
    expect(response.statusCode).toBe(403);
  });

  it("n'autorise pas automatiquement l'origine de prévisualisation hors Vite", async () => {
    vi.stubEnv("CORS_ORIGIN", "https://existing.test");
    vi.stubEnv("FUSION_ENV_ORIGIN", "https://preview.test");
    const api = createNetlifyHandler((app) => {
      app.post("/api/test-origin", (_req, res) => res.sendStatus(204));
    });
    const request = event("/api/test-origin", "POST");
    request.headers.origin = "https://preview.test";
    const response = (await api(request, {})) as { statusCode: number; headers: Record<string, string> };
    expect(response.statusCode).toBe(403);
  });
});

describe("adaptateur Netlify", () => {
  it("sert /api/ping en 200", async () => {
    const response = (await handler(event("/api/ping"), {} as never)) as { statusCode: number };
    expect(response.statusCode).toBe(200);
  });

  it("refuse /api/data sans jeton en 401", async () => {
    const response = (await dataHandler(event("/api/data/dashboard"), {} as never)) as { statusCode: number };
    expect(response.statusCode).toBe(401);
  });
});
