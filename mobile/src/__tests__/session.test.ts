/**
 * Native session handling: the token is kept only in secure storage, sent as a
 * bearer token with the app's device key, never via cookies, and removed on
 * logout (even offline) and on session expiry.
 */
const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItemAsync: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
  deleteItemAsync: jest.fn(async (k: string) => void mockStore.delete(k)),
}));

process.env.EXPO_PUBLIC_API_URL = "https://api.test";

type Call = { url: string; init: RequestInit & { headers: Record<string, string> } };
const calls: Call[] = [];
let respond: (url: string) => { status: number; body: unknown } = () => ({ status: 200, body: { data: {} } });
// expo's runtime installs fetch as a lazy getter, so define it explicitly.
const mockFetch = jest.fn(async (url: string, init: Call["init"]) => {
  calls.push({ url, init });
  const r = respond(url);
  if (r.status === -1) throw new TypeError("Network request failed");
  return { ok: r.status < 400, status: r.status, json: async () => r.body } as Response;
});
Object.defineProperty(globalThis, "fetch", { value: mockFetch, configurable: true, writable: true });

const TOKEN = "t".repeat(43);
const future = new Date(Date.now() + 86_400_000).toISOString();

type Mods = typeof import("@/lib/api/endpoints") & typeof import("@/lib/api/session-store") & { client: typeof import("@/lib/api/client") };
const load = (): Mods => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const m = { ...require("@/lib/api/endpoints"), ...require("@/lib/api/session-store"), client: require("@/lib/api/client") } as Mods;
  /* eslint-enable @typescript-eslint/no-require-imports */
  // Re-requiring expo modules re-installs its fetch, so put the mock back afterwards.
  Object.defineProperty(globalThis, "fetch", { value: mockFetch, configurable: true, writable: true });
  return m;
};

beforeEach(() => {
  mockStore.clear();
  calls.length = 0;
  jest.resetModules();
  respond = () => ({ status: 200, body: { data: {} } });
});

describe("native sessions", () => {
  it("identifies the app and its device, uses no cookies, and sends no token before sign-in", async () => {
    const m = load();
    expect(m.client.apiConfigured).toBe(true);
    await m.users.me();
    const h = calls[0]!.init.headers;
    expect(h["X-PAYZEN-Client"]).toBe("mobile");
    expect(h["X-Device-Key"]).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(h["User-Agent"]).toMatch(/^PAYZEN\/[\d.]+ \(/);
    expect(h.Authorization).toBeUndefined();
    expect(calls[0]!.init.credentials).toBe("omit");
    // The device key persists across launches.
    expect(mockStore.get("pz.device")).toBe(h["X-Device-Key"]);
  });

  it("keeps the issued token in secure storage and sends it as a bearer token", async () => {
    const m = load();
    expect(m.client.apiConfigured).toBe(true);
    respond = (url) => (url.endsWith("/auth/login") ? { status: 200, body: { data: { status: "AUTHENTICATED", user: { id: "u", email: "a@b.c" }, session: { token: TOKEN, expiresAt: future } } } } : { status: 200, body: { data: {} } });
    await m.auth.login({ email: "a@b.c", password: "x" });
    expect(JSON.parse(mockStore.get("pz.session")!).token).toBe(TOKEN);
    await m.users.me();
    expect(calls[1]!.init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    // No CSRF header: bearer sessions don't need it.
    expect(calls[1]!.init.headers["X-CSRF-Token"]).toBeUndefined();
  });

  it("restores the session after an app restart", async () => {
    mockStore.set("pz.session", JSON.stringify({ token: TOKEN, expiresAt: future, issuedAt: new Date().toISOString() }));
    const m = load();
    expect(m.client.apiConfigured).toBe(true);
    await m.users.me();
    expect(calls[0]!.init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
  });

  it("drops an expired stored session instead of sending it", async () => {
    mockStore.set("pz.session", JSON.stringify({ token: TOKEN, expiresAt: new Date(Date.now() - 1000).toISOString(), issuedAt: new Date().toISOString() }));
    const m = load();
    expect(m.client.apiConfigured).toBe(true);
    await m.users.me();
    expect(calls[0]!.init.headers.Authorization).toBeUndefined();
    expect(mockStore.has("pz.session")).toBe(false);
  });

  it("removes the session from the phone on logout even when the server can't be reached", async () => {
    mockStore.set("pz.session", JSON.stringify({ token: TOKEN, expiresAt: future, issuedAt: new Date().toISOString() }));
    const m = load();
    expect(m.client.apiConfigured).toBe(true);
    respond = () => ({ status: -1, body: null });
    await expect(m.auth.logout()).rejects.toMatchObject({ code: "NETWORK_ERROR" });
    expect(mockStore.has("pz.session")).toBe(false);
    expect(m.currentToken()).toBeNull();
  });

  it("clears the session and notifies listeners when the server says it expired", async () => {
    mockStore.set("pz.session", JSON.stringify({ token: TOKEN, expiresAt: future, issuedAt: new Date().toISOString() }));
    const m = load();
    expect(m.client.apiConfigured).toBe(true);
    const expired = jest.fn();
    m.client.onSessionExpired(expired);
    respond = () => ({ status: 401, body: { error: { code: "SESSION_EXPIRED", message: "Your session has expired." } } });
    await expect(m.users.me()).rejects.toMatchObject({ code: "SESSION_EXPIRED" });
    expect(expired).toHaveBeenCalledTimes(1);
    expect(mockStore.has("pz.session")).toBe(false);
  });

  it("deletes the account and removes the session from the phone", async () => {
    mockStore.set("pz.session", JSON.stringify({ token: TOKEN, expiresAt: future, issuedAt: new Date().toISOString() }));
    const m = load();
    await m.users.deleteAccount("Correct-Horse-9");
    expect(calls[0]!.url).toBe("https://api.test/api/v1/users/me");
    expect(calls[0]!.init.method).toBe("DELETE");
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ password: "Correct-Horse-9", confirm: "DEACTIVATE" });
    expect(mockStore.has("pz.session")).toBe(false);
    expect(m.currentToken()).toBeNull();
  });

  it("keeps the user signed in when the password for deletion is wrong", async () => {
    mockStore.set("pz.session", JSON.stringify({ token: TOKEN, expiresAt: future, issuedAt: new Date().toISOString() }));
    const m = load();
    const expired = jest.fn();
    m.client.onSessionExpired(expired);
    respond = () => ({ status: 422, body: { error: { code: "INVALID_CREDENTIALS", message: "Your password is incorrect" } } });
    await expect(m.users.deleteAccount("nope")).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    expect(mockStore.has("pz.session")).toBe(true);
    expect(expired).not.toHaveBeenCalled();
  });

  it("generates 32-character url-safe device keys", () => {
    const { newDeviceKey } = load();
    const keys = new Set(Array.from({ length: 50 }, () => newDeviceKey()));
    expect(keys.size).toBe(50);
    for (const k of keys) expect(k).toMatch(/^[A-Za-z0-9_-]{32}$/);
  });
});
