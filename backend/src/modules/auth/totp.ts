import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomInt } from "node:crypto";
import { safeEqual } from "../../common/crypto.js";

/**
 * Time-based one-time passwords (RFC 6238 over RFC 4226 HOTP): HMAC-SHA1, 30-second steps,
 * 6 digits, the parameters every authenticator app supports. Pure functions; no I/O.
 */

export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Accept the previous and next step too (±30 s of clock drift). */
export const TOTP_WINDOW = 1;

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const clean = s.replace(/=+$/, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = B32.indexOf(ch);
    if (idx < 0) throw new Error("invalid base32");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** 160-bit secret, the size RFC 4226 recommends for HMAC-SHA1. */
export const newTotpSecret = () => base32Encode(randomBytes(20));

export function hotp(secret: Buffer, counter: bigint, digits = TOTP_DIGITS): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(counter);
  const mac = createHmac("sha1", secret).update(msg).digest();
  const offset = mac[mac.length - 1]! & 0x0f;
  const bin = ((mac[offset]! & 0x7f) << 24) | (mac[offset + 1]! << 16) | (mac[offset + 2]! << 8) | mac[offset + 3]!;
  return String(bin % 10 ** digits).padStart(digits, "0");
}

export const timeStep = (nowMs: number) => BigInt(Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS));

/**
 * Returns the matching time step, or null. Every candidate in the window is compared (constant
 * work regardless of which one matches). The caller must reject steps at or below the last one
 * used, which makes each code single-use.
 */
export function verifyTotp(base32Secret: string, code: string, nowMs: number, window = TOTP_WINDOW): bigint | null {
  if (!/^\d{6}$/.test(code)) return null;
  const key = base32Decode(base32Secret);
  const current = timeStep(nowMs);
  let match: bigint | null = null;
  for (let d = -window; d <= window; d++) {
    const step = current + BigInt(d);
    if (safeEqual(hotp(key, step), code) && match === null) match = step;
  }
  return match;
}

export function otpauthUri(base32Secret: string, account: string, issuer = "PAYZEN") {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({ secret: base32Secret, issuer, algorithm: "SHA1", digits: String(TOTP_DIGITS), period: String(TOTP_PERIOD_SECONDS) });
  return `otpauth://totp/${label}?${params.toString()}`;
}

// ── Secret encryption at rest ──────────────────────────────────────────────

/** MFA_ENCRYPTION_KEY is 32 random bytes, base64url (43 characters). */
export const decodeMfaKey = (key: string) => {
  const buf = Buffer.from(key, "base64url");
  if (buf.length !== 32) throw new Error("MFA_ENCRYPTION_KEY must decode to 32 bytes");
  return buf;
};

/** AES-256-GCM with a random 96-bit IV; the user id is bound as associated data. */
export function encryptSecret(key: Buffer, plaintext: string, aad: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(plaintext, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), ct.toString("base64url"), c.getAuthTag().toString("base64url")].join(".");
}

export function decryptSecret(key: Buffer, blob: string, aad: string): string {
  const [v, iv, ct, tag] = blob.split(".");
  if (v !== "v1" || !iv || !ct || !tag) throw new Error("unsupported secret format");
  // Full 16-byte tags only: GCM would otherwise accept a truncated tag (a prefix of the real one).
  const d = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"), { authTagLength: 16 });
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
}

// ── Backup codes ───────────────────────────────────────────────────────────

/** Crockford base32 without I, L, O, U: easy to read back from paper. */
const BACKUP_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const BACKUP_CODE_COUNT = 10;

/** 10 characters = 50 bits each, shown as XXXXX-XXXXX. */
export function newBackupCode() {
  const pick = () => BACKUP_ALPHABET[randomInt(0, BACKUP_ALPHABET.length)];
  const half = () => Array.from({ length: 5 }, pick).join("");
  return `${half()}-${half()}`;
}

/** Accepts lower case, spaces and a missing dash; maps look-alike letters. Null if it can't be a backup code. */
export function normaliseBackupCode(input: string): string | null {
  const s = input.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (!/^[0-9A-HJKMNP-TV-Z]{10}$/.test(s)) return null;
  return s;
}
