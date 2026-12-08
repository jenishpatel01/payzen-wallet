import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, setReauthHandler } from "../client";

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const reauthRequired = () => reply(403, { error: { code: "REAUTHENTICATION_REQUIRED", message: "Confirm it's you", requestId: "r1" } });

afterEach(() => {
  setReauthHandler(null);
  vi.unstubAllGlobals();
});

describe("reauthentication retry", () => {
  it("retries the action once after the user confirms", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(reauthRequired()).mockResolvedValueOnce(reply(200, { data: { trusted: true } }));
    vi.stubGlobal("fetch", fetch);
    const handler = vi.fn().mockResolvedValue(true);
    setReauthHandler(handler);
    await expect(api.post("/security/devices/d1/trust")).resolves.toEqual({ trusted: true });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1]![0]).toBe("/api/v1/security/devices/d1/trust");
  });

  it("fails with the original error when the user cancels", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reauthRequired()));
    setReauthHandler(vi.fn().mockResolvedValue(false));
    await expect(api.post("/security/sessions/revoke-others")).rejects.toMatchObject({ status: 403, code: "REAUTHENTICATION_REQUIRED" });
  });

  it("asks at most once per action, even if the server asks again", async () => {
    const fetch = vi.fn().mockImplementation(async () => reauthRequired());
    vi.stubGlobal("fetch", fetch);
    const handler = vi.fn().mockResolvedValue(true);
    setReauthHandler(handler);
    await expect(api.post("/auth/mfa/disable", { code: "123456" })).rejects.toBeInstanceOf(ApiError);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("does nothing special without a registered dialog", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reauthRequired()));
    await expect(api.post("/security/sessions/revoke-others")).rejects.toMatchObject({ code: "REAUTHENTICATION_REQUIRED" });
  });
});
