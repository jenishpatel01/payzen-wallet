/**
 * Minimal client for a TRON full node's HTTP API (`/wallet/*`), one per
 * endpoint. Endpoint selection, retries and timeouts live in the provider pool;
 * this only performs one POST and classifies failures.
 */

export type TronRequest = (path: string, body: Record<string, unknown>, signal: AbortSignal) => Promise<unknown>;

export class TronHttpError extends Error {
  constructor(
    readonly status: number,
    path: string,
  ) {
    super(`TRON node answered HTTP ${status} for ${path}`);
    this.name = "TronHttpError";
  }
}

/**
 * TronGrid hosts accept an API key header; it is sent to *.trongrid.io only,
 * never to other providers.
 */
export function tronHttp(baseUrl: string, apiKey?: string): TronRequest {
  const base = baseUrl.replace(/\/+$/, "");
  const host = new URL(base).host;
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (apiKey && /(^|\.)trongrid\.io$/.test(host)) headers["TRON-PRO-API-KEY"] = apiKey;
  return async (path, body, signal) => {
    const res = await fetch(`${base}${path}`, { method: "POST", headers, body: JSON.stringify(body), signal });
    if (!res.ok) throw new TronHttpError(res.status, path);
    return res.json();
  };
}

/** Transport failures and overloaded/rate-limited nodes; anything else is the node's answer. */
export function isRetryableTronError(err: unknown): boolean {
  const e = err as { name?: string; status?: number; message?: string; cause?: unknown };
  if (e instanceof TronHttpError) return e.status === 429 || e.status >= 500;
  if (e?.name === "AbortError" || e?.name === "TimeoutError") return true;
  if (err instanceof TypeError) return true; // fetch failed: DNS, refused, reset
  return /ECONNREFUSED|ENOTFOUND|ECONNRESET|fetch failed/i.test(e?.message ?? "");
}
