/**
 * Key derivation for every chain family PAYZEN supports, from one BIP-39 phrase.
 *
 *   EVM     m/44'/60'/0'/0/0   secp256k1 (MetaMask, Rabby, Trust …)
 *   TRON    m/44'/195'/0'/0/0  secp256k1, Base58Check "T…" address (TronLink, Trust)
 *   Solana  m/44'/501'/0'/0'   ed25519 via SLIP-0010 (Phantom, Solflare, Trust)
 *
 * Runs on the phone only. Private keys are returned as byte arrays so callers
 * can wipe them right after one signature; addresses are the only output that
 * leaves the device.
 */
import { mnemonicToSeedSync, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { HDKey } from "@scure/bip32";
import { ed25519 } from "@noble/curves/ed25519.js";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha512 } from "@noble/hashes/sha2.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { b58, concat, toHex, tronBase58check, wipe } from "./bytes";

export type Family = "evm" | "solana" | "tron";
export const PATHS: Record<Family, string> = { evm: "m/44'/60'/0'/0/0", tron: "m/44'/195'/0'/0/0", solana: "m/44'/501'/0'/0'" };

export function normalisePhrase(input: string) {
  return input.trim().toLowerCase().replace(/\s+/g, " ");
}

export function isValidPhrase(input: string) {
  const p = normalisePhrase(input);
  const n = p.split(" ").length;
  return (n === 12 || n === 24) && validateMnemonic(p, wordlist);
}

export function seedFromPhrase(phrase: string): Uint8Array {
  const p = normalisePhrase(phrase);
  if (!isValidPhrase(p)) throw new Error("Invalid recovery phrase");
  return mnemonicToSeedSync(p);
}

function secpKey(seed: Uint8Array, path: string): Uint8Array {
  const node = HDKey.fromMasterSeed(seed).derive(path);
  if (!node.privateKey) throw new Error("Derivation failed");
  return node.privateKey.slice();
}

/** EIP-55 checksummed address for a secp256k1 private key. */
export function evmAddress(privateKey: Uint8Array) {
  const pub = secp256k1.getPublicKey(privateKey, false);
  const lower = toHex(keccak_256(pub.subarray(1)).subarray(12));
  const hash = toHex(keccak_256(new TextEncoder().encode(lower)));
  return `0x${[...lower].map((ch, i) => (parseInt(hash[i]!, 16) >= 8 ? ch.toUpperCase() : ch)).join("")}`;
}

/** TRON address bytes: 0x41 || last 20 bytes of keccak256(uncompressed public key). */
export function tronAddressBytes(publicKeyUncompressed: Uint8Array) {
  return concat(new Uint8Array([0x41]), keccak_256(publicKeyUncompressed.subarray(1)).subarray(12));
}
export const tronAddressFromBytes = (b: Uint8Array) => tronBase58check.encode(b);
export function tronAddress(privateKey: Uint8Array) {
  return tronAddressFromBytes(tronAddressBytes(secp256k1.getPublicKey(privateKey, false)));
}
export function tronBytesFromAddress(address: string) {
  const b = tronBase58check.decode(address);
  if (b.length !== 21 || b[0] !== 0x41) throw new Error("Not a TRON address");
  return b;
}

/** SLIP-0010 ed25519 derivation (hardened segments only). */
export function slip10Ed25519(seed: Uint8Array, path: string): Uint8Array {
  if (!/^m(\/\d+')+$/.test(path)) throw new Error("ed25519 paths must be fully hardened");
  let I = hmac(sha512, new TextEncoder().encode("ed25519 seed"), seed);
  let key = I.slice(0, 32);
  let chain = I.slice(32);
  for (const seg of path.split("/").slice(1)) {
    const index = (parseInt(seg, 10) + 0x80000000) >>> 0;
    const data = concat(new Uint8Array([0]), key, new Uint8Array([index >>> 24, (index >>> 16) & 0xff, (index >>> 8) & 0xff, index & 0xff]));
    const next = hmac(sha512, chain, data);
    wipe(key, chain, I);
    I = next;
    key = I.slice(0, 32);
    chain = I.slice(32);
  }
  wipe(chain, I);
  return key;
}

export const solanaAddress = (secret: Uint8Array) => b58.encode(ed25519.getPublicKey(secret));

export interface DerivedKey {
  family: Family;
  address: string;
  /** secp256k1 private key (EVM, TRON) or ed25519 seed (Solana). Wipe after use. */
  secret: Uint8Array;
}

export function deriveKey(seed: Uint8Array, family: Family): DerivedKey {
  if (family === "solana") {
    const secret = slip10Ed25519(seed, PATHS.solana);
    return { family, address: solanaAddress(secret), secret };
  }
  const secret = secpKey(seed, PATHS[family]);
  return { family, address: family === "evm" ? evmAddress(secret) : tronAddress(secret), secret };
}

/** Public addresses for every family (no secrets returned). */
export function addressesFromPhrase(phrase: string): Record<Family, string> {
  const seed = seedFromPhrase(phrase);
  try {
    const out = {} as Record<Family, string>;
    for (const f of ["evm", "solana", "tron"] as const) {
      const k = deriveKey(seed, f);
      out[f] = k.address;
      wipe(k.secret);
    }
    return out;
  } finally {
    wipe(seed);
  }
}
