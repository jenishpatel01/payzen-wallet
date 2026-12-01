import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

/** URL-safe random token (default 32 bytes = 256 bits of entropy). */
export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");

export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

export const hmac = (secret: string, value: string) => createHmac("sha256", secret).update(value).digest("base64url");

/** Constant-time string comparison (length is not secret here). */
export function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Uniform 6-digit numeric code from a CSPRNG (no modulo bias). */
export const numericCode = (digits = 6) => randomInt(0, 10 ** digits).toString().padStart(digits, "0");

/** Human-friendly reference such as PZ-7Q4K-2M9D (Crockford base32, no ambiguous chars). */
export function reference(prefix = "PZ") {
  const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  const pick = () => alphabet[randomInt(0, alphabet.length)];
  const block = () => Array.from({ length: 4 }, pick).join("");
  return `${prefix}-${block()}-${block()}`;
}
