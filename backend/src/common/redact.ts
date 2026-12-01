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
