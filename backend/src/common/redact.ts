/**
 * Redaction for logs and audit metadata. Keys are matched case-insensitively.
 * Anything that looks like a credential, a secret or key material is replaced.
 */
const SENSITIVE = /pass(word)?|secret|token|otp|code|cookie|authorization|seed|mnemonic|phrase|private|signature|signed|apikey|api_key/i;

export function redact<T>(value: T, depth = 0): T {
  if (depth > 6 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1)) as T;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SENSITIVE.test(k) ? "[REDACTED]" : redact(v, depth + 1);
  }
  return out as T;
}

/**
 * Strips credentials out of free text (error messages, stacks) before it leaves the process.
 * RPC and provider URLs often carry API keys in the path or query (`/v2/<key>`, `?apikey=`),
 * and client libraries copy the full URL into error messages, so every URL is cut down to
 * its scheme and host. Connection strings (`postgres://user:pass@`), bearer tokens and
 * JSON-RPC request bodies go too.
 */
const URL_IN_TEXT = /\b([a-z][a-z0-9+.-]*):\/\/(?:[^\s/@"'<>]*@)?([^\s/?#"'<>]+)[^\s"'<>]*/gi;
export function scrubText(text: string): string {
  return text
    .replace(URL_IN_TEXT, (_m, scheme: string, host: string) => `${scheme}://${host}/[redacted]`)
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g, "$1 [REDACTED]")
    // viem copies the JSON-RPC request (e.g. a signed transaction) into its messages.
    .replace(/^(\s*Request body:).*$/gm, "$1 [redacted]");
}

/**
 * Error serializer for logs and error reports: name, code, scrubbed message and stack, and
 * the same for each `cause` (wrapped RPC errors keep the provider's error as their cause).
 * Other properties are dropped: client libraries attach request bodies, headers and URLs.
 */
export function serializeError(err: unknown, depth = 0): Record<string, unknown> | string | undefined {
  if (err === undefined || err === null) return undefined;
  if (typeof err !== "object") return scrubText(String(err));
  const e = err as { name?: unknown; message?: unknown; stack?: unknown; code?: unknown; status?: unknown; cause?: unknown };
  const out: Record<string, unknown> = { type: typeof e.name === "string" ? e.name : "Error" };
  if (typeof e.message === "string") out.message = scrubText(e.message);
  if (typeof e.code === "string" || typeof e.code === "number") out.code = e.code;
  if (typeof e.status === "number") out.status = e.status;
  if (typeof e.stack === "string") out.stack = scrubText(e.stack);
  if (e.cause !== undefined && depth < 3) out.cause = serializeError(e.cause, depth + 1);
  return out;
}

/** Paths for pino's fast redaction in HTTP logs. */
export const LOG_REDACT_PATHS = [
  "req.headers.cookie",
  "req.headers.authorization",
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
];

/** Truncate an IP to /24 (IPv4) or /48 (IPv6) before storing it. */
export function ipPrefix(ip: string | undefined | null): string | null {
  if (!ip) return null;
  const v4 = ip.replace(/^::ffff:/, "");
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v4)) return v4.split(".").slice(0, 3).join(".") + ".0/24";
  if (ip.includes(":")) return ip.split(":").slice(0, 3).join(":") + "::/48";
  return null;
}
