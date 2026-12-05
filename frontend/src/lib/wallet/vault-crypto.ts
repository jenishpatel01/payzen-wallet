/**
 * Recovery-phrase encryption for the PAYZEN web wallet.
 *
 * No custom cryptography: everything here is the browser's WebCrypto API
 * (also available in Node 20+ as globalThis.crypto):
 *   - key derivation: PBKDF2-HMAC-SHA256, 600,000 iterations (OWASP 2023),
 *     16-byte random salt, from the user's wallet password
 *   - encryption: AES-256-GCM with a 12-byte random IV (authenticated, so a
 *     wrong password or tampered record fails to decrypt rather than returning
 *     garbage)
 * The derived key is created non-extractable and never leaves this module.
 * Only the ciphertext record is ever stored (see vault-store.ts).
 */

export const VAULT_VERSION = 1;
export const PBKDF2_ITERATIONS = 600_000;

export interface VaultRecord {
  v: typeof VAULT_VERSION;
  /** Public EVM address the phrase derives (m/44'/60'/0'/0/0); lets us check a vault without decrypting it */
  address: string;
  kdf: { name: "PBKDF2"; hash: "SHA-256"; iterations: number; salt: string };
  cipher: { name: "AES-GCM"; iv: string };
  data: string;
  createdAt: string;
}

export class VaultError extends Error {
  constructor(
    readonly code: "WRONG_PASSWORD" | "WEAK_PASSWORD" | "NO_VAULT" | "UNSUPPORTED" | "CORRUPT" | "ACCOUNT_MISMATCH",
    message: string,
  ) {
    super(message);
    this.name = "VaultError";
  }
}

const subtle = () => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new VaultError("UNSUPPORTED", "This browser can't encrypt a wallet (WebCrypto is unavailable). Use a current browser over HTTPS.");
  return s;
};

const b64 = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Rules for the wallet password. It protects the phrase against anyone who copies the encrypted record. */
export function checkVaultPassword(pw: string): string | null {
  if (pw.length < 10) return "Use at least 10 characters.";
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (classes < 3) return "Mix at least three of: lower case, upper case, numbers, symbols.";
  return null;
}

async function deriveKey(password: string, salt: Uint8Array, iterations: number) {
  const s = subtle();
  const base = await s.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return s.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function encryptPhrase(phrase: string, password: string, address: string, iterations = PBKDF2_ITERATIONS): Promise<VaultRecord> {
  const weak = checkVaultPassword(password);
  if (weak) throw new VaultError("WEAK_PASSWORD", weak);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, iterations);
  const ct = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, new TextEncoder().encode(phrase)));
  return {
    v: VAULT_VERSION,
    address,
    kdf: { name: "PBKDF2", hash: "SHA-256", iterations, salt: b64(salt) },
    cipher: { name: "AES-GCM", iv: b64(iv) },
    data: b64(ct),
    createdAt: new Date().toISOString(),
  };
}

export async function decryptPhrase(record: VaultRecord, password: string): Promise<string> {
  if (record?.v !== VAULT_VERSION || record.kdf?.name !== "PBKDF2" || record.cipher?.name !== "AES-GCM") throw new VaultError("CORRUPT", "This wallet's encrypted data is unreadable. Restore it from your recovery phrase.");
  const key = await deriveKey(password, unb64(record.kdf.salt), record.kdf.iterations);
  try {
    const pt = await subtle().decrypt({ name: "AES-GCM", iv: unb64(record.cipher.iv) as BufferSource }, key, unb64(record.data) as BufferSource);
    return new TextDecoder().decode(pt);
  } catch {
    // GCM authentication failure: wrong password (or a tampered record). Never say which.
    throw new VaultError("WRONG_PASSWORD", "That wallet password isn't right.");
  }
}
