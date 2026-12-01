/**
 * PAYZEN API client (same backend as the website: /api/v1).
 *
 * Sessions: the backend issues an opaque HttpOnly session cookie. iOS
 * (NSHTTPCookieStorage) and Android (OkHttp cookie jar) store and send it
 * automatically with `credentials: "include"`, so this layer never touches the
 * session token. Unsafe requests carry the session-bound CSRF token, which the
 * backend returns from GET /auth/session and which is kept in memory only.
 *
 * EXPO_PUBLIC_API_URL is public configuration (no secrets belong in the bundle).
 */

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/$/, "");
export const apiConfigured = API_URL.length > 0;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
    readonly requestId?: string | null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

let csrfToken: string | null = null;
export const setCsrfToken = (t: string | null) => {
  csrfToken = t;
};

type Listener = () => void;
const sessionListeners = new Set<Listener>();
/** Subscribe to "the session ended" (401 SESSION_EXPIRED / UNAUTHENTICATED). */
export const onSessionExpired = (fn: Listener) => {
  sessionListeners.add(fn);
  return () => void sessionListeners.delete(fn);
};

export interface RequestOptions {
  signal?: AbortSignal;
  idempotencyKey?: string;
  timeoutMs?: number;
}

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

async function request<T>(method: Method, path: string, body?: unknown, opts: RequestOptions = {}): Promise<{ data: T; nextCursor: string | null }> {
  if (!apiConfigured) throw new ApiError(0, "NOT_CONFIGURED", "This build has no PAYZEN server configured (EXPO_PUBLIC_API_URL).");
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET" && csrfToken) headers["X-CSRF-Token"] = csrfToken;
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;

  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), opts.timeoutMs ?? 20_000);
  const onAbort = () => timeout.abort();
  opts.signal?.addEventListener("abort", onAbort);

  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/v1${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "include",
      signal: timeout.signal,
    });
  } catch {
    if (opts.signal?.aborted) throw new ApiError(0, "ABORTED", "Request cancelled");
    throw new ApiError(0, "NETWORK_ERROR", "Can't reach PAYZEN. Check your connection and try again.");
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
  }

  const json = (await res.json().catch(() => null)) as { data?: T; meta?: { nextCursor: string | null }; error?: { code: string; message: string; details?: unknown; requestId?: string } } | null;
  if (!res.ok || !json || json.error) {
    const e = json?.error;
    const err = new ApiError(res.status, e?.code ?? "HTTP_ERROR", e?.message ?? "Something went wrong. Please try again.", e?.details, e?.requestId);
    if (res.status === 401 && (err.code === "SESSION_EXPIRED" || err.code === "UNAUTHENTICATED") && !path.startsWith("/auth/")) {
      sessionListeners.forEach((fn) => fn());
    }
    throw err;
  }
  return { data: json.data as T, nextCursor: json.meta?.nextCursor ?? null };
}

export const api = {
  get: async <T>(path: string, opts?: RequestOptions) => (await request<T>("GET", path, undefined, opts)).data,
  page: async <T>(path: string, opts?: RequestOptions) => {
    const r = await request<T[]>("GET", path, undefined, opts);
    return { items: r.data, nextCursor: r.nextCursor };
  },
  post: async <T>(path: string, body: unknown = {}, opts?: RequestOptions) => (await request<T>("POST", path, body, opts)).data,
  patch: async <T>(path: string, body: unknown, opts?: RequestOptions) => (await request<T>("PATCH", path, body, opts)).data,
  put: async <T>(path: string, body: unknown, opts?: RequestOptions) => (await request<T>("PUT", path, body, opts)).data,
  del: async <T>(path: string, opts?: RequestOptions) => (await request<T>("DELETE", path, undefined, opts)).data,
};

export function errorMessage(err: unknown, fallback = "Something went wrong. Please try again.") {
  if (err instanceof ApiError) {
    if (err.code === "RATE_LIMITED") return "Too many attempts. Wait a minute and try again.";
    return err.message || fallback;
  }
  return fallback;
}

/** UUID v4 for Idempotency-Key (reuse the same key when retrying the same action). */
export function idempotencyKey() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
