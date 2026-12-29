import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loginChef } from "./authService";
import { getOrCreateDeviceId } from "./offline/deviceTrust";
import { saveChefSession } from "./sessionStore";

vi.mock("./offline/deviceTrust", () => ({
  getOrCreateDeviceId: vi.fn(),
  storeDeviceTrust: vi.fn(),
}));

vi.mock("./sessionStore", () => ({
  saveChefSession: vi.fn(),
  loadChefSession: vi.fn(),
  clearChefSession: vi.fn(),
  restoreChefSession: vi.fn(),
}));

describe("loginChef", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getOrCreateDeviceId).mockRejectedValue(new Error("IndexedDB unavailable"));
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => vi.unstubAllGlobals());

  it("retourne une erreur de connexion lisible si la passerelle renvoie du texte", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response("upstream connect error", {
        status: 502,
        headers: { "Content-Type": "text/plain" },
      }),
    );

    const result = await loginChef("123456", "secret", "Prénom", "Nom");

    expect(result.error).toBe("تعذّر الاتصال بالخادم. يرجى المحاولة مرة أخرى.");
    expect(result.data).toBeNull();
    expect(saveChefSession).not.toHaveBeenCalled();
  });

  it("préserve le message JSON des erreurs d’authentification", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify({ error: "Identifiants invalides", data: null }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const result = await loginChef("123456", "secret", "Prénom", "Nom");

    expect(result.error).toBe("Identifiants invalides");
    expect(result.data).toBeNull();
  });
});
