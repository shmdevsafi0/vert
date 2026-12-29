import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { unlockFieldAccess } from "./teamAccess";
import { getAuthHeaders } from "../api";
import { setFieldAccessToken } from "../sessionStore";
import { getOrCreateDeviceId } from "./deviceTrust";

vi.mock("../api", () => ({ getAuthHeaders: vi.fn() }));
vi.mock("../sessionStore", () => ({
  clearFieldAccessToken: vi.fn(),
  getFieldAccessToken: vi.fn(),
  setFieldAccessToken: vi.fn(),
  isJwtStillValid: vi.fn(),
}));
vi.mock("./deviceTrust", () => ({ getOrCreateDeviceId: vi.fn() }));

describe("unlockFieldAccess", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthHeaders).mockResolvedValue({});
    vi.mocked(getOrCreateDeviceId).mockResolvedValue("device-1");
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => vi.unstubAllGlobals());

  it("distingue une clé incorrecte", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 403 }));

    await expect(unlockFieldAccess("wrong-key")).resolves.toBe("invalid");
  });

  it("distingue une configuration serveur manquante", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 503 }));

    await expect(unlockFieldAccess("team-key")).resolves.toBe("not-configured");
  });

  it("enregistre le jeton renvoyé pour une clé valide", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify({ ok: true, token: "signed-token" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(unlockFieldAccess("team-key")).resolves.toBe("success");
    expect(setFieldAccessToken).toHaveBeenCalledWith("signed-token");
  });
});
