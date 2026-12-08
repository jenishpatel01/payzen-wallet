/**
 * PAYZEN API client.
 *
 * The backend is reached same-origin at /api/v1 (Next rewrites proxy it, see
 * next.config.ts), so session cookies are first-party and HttpOnly. This file
 * never sees the session token. Unsafe requests echo the readable CSRF cookie
 * in X-CSRF-Token, which the backend checks against the session.
 *
 * Backend mode is opt-in: NEXT_PUBLIC_PAYZEN_BACKEND=1. Without it every
 * screen keeps using the local demo services.
 */

export const BACKEND_ENABLED = process.env.NEXT_PUBLIC_PAYZEN_BACKEND === "1";

const BASE = "/api/v1";

/** Fired on window when a protected request comes back 401 (expired, revoked or missing session). */
export const SESSION_EXPIRED_EVENT = "payzen:session-expired";

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
  requestId?: string | null;
}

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

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

function csrfToken(): string | undefined {
  if (typeof document === "undefined") return undefined;
  const m = document.cookie.match(/(?:^|;\s*)(?:__Host-)?pz_csrf=([^;]+)/);
  return m?.[1] ? decodeURIComponent(m[1]) : undefined;
}

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

/**
 * Sensitive actions answer REAUTHENTICATION_REQUIRED when the last sign-in is too old. The
 * reauthentication dialog registers itself here; the request is retried once after the user
 * confirms their password, or fails with the original error if they cancel.
 */
let reauthHandler: (() => Promise<boolean>) | null = null;
export const setReauthHandler = (handler: (() => Promise<boolean>) | null) => {
  reauthHandler = handler;
};

async function request<T>(method: Method, path: string, body?: unknown, opts: { idempotencyKey?: string; signal?: AbortSignal; retried?: boolean } = {}): Promise<{ data: T; meta?: { nextCursor: string | null } }> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET") {
    const csrf = csrfToken();
    if (csrf) headers["X-CSRF-Token"] = csrf;
  }
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;

  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: "same-origin", signal: opts.signal, cache: "no-store" });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Can't reach PAYZEN right now. Check your connection and try again.");
  }
  const json = (await res.json().catch(() => null)) as { data?: T; meta?: { nextCursor: string | null }; error?: ApiErrorBody } | null;
  if (!res.ok || !json || json.error) {
    const e = json?.error;
    const code = e?.code ?? "HTTP_ERROR";
    // An expired or missing session on a protected call: tell the app once, centrally (see lib/live/session.ts).
    if (res.status === 401 && !path.startsWith("/auth/") && typeof window !== "undefined") window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT, { detail: { code } }));
    if (code === "REAUTHENTICATION_REQUIRED" && !opts.retried && reauthHandler && (await reauthHandler())) return request<T>(method, path, body, { ...opts, retried: true });
    throw new ApiError(res.status, code, e?.message ?? "Something went wrong. Please try again.", e?.details, e?.requestId);
  }
  return { data: json.data as T, meta: json.meta };
}

export const api = {
  get: async <T>(path: string, signal?: AbortSignal) => (await request<T>("GET", path, undefined, { signal })).data,
  page: async <T>(path: string): Promise<Page<T>> => {
    const r = await request<T[]>("GET", path);
    return { items: r.data, nextCursor: r.meta?.nextCursor ?? null };
  },
  post: async <T>(path: string, body: unknown = {}, opts: { idempotencyKey?: string } = {}) => (await request<T>("POST", path, body, opts)).data,
  patch: async <T>(path: string, body: unknown) => (await request<T>("PATCH", path, body)).data,
  put: async <T>(path: string, body: unknown) => (await request<T>("PUT", path, body)).data,
  del: async <T>(path: string, body?: unknown) => (await request<T>("DELETE", path, body)).data,
};

/** Fresh idempotency key for one user action (reuse it when retrying that same action). */
export const newIdempotencyKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/** User-facing message for an API error (falls back to the server's message). */
export function errorMessage(err: unknown, fallback = "Something went wrong. Please try again.") {
  if (err instanceof ApiError) {
    if (err.code === "RATE_LIMITED") return "Too many attempts. Please wait a minute and try again.";
    return err.message || fallback;
  }
  return fallback;
}
