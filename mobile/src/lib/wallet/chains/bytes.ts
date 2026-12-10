/**
 * Byte helpers for the on-device signers. Pure TypeScript (no React Native
 * imports) so the backend's contract tests can run the exact same code.
 */
import { base58, base64, createBase58check, hex } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";

export const b58 = base58;
export const b64 = base64;
export const tronBase58check = createBase58check(sha256);

export function fromHex(h: string): Uint8Array {
  const s = h.replace(/^0x/i, "").toLowerCase();
  if (s.length % 2 || !/^[0-9a-f]*$/.test(s)) throw new Error("Invalid hex");
  return hex.decode(s);
}
export const toHex = (b: Uint8Array) => hex.encode(b);

export function concat(...parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function equalBytes(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i]! ^ b[i]!;
  return d === 0;
}

/** Overwrites key material once it's no longer needed (best effort in a GC'd runtime). */
export function wipe(...arrays: (Uint8Array | null | undefined)[]) {
  for (const a of arrays) a?.fill(0);
}

export function u64le(b: Uint8Array, at: number): bigint {
  let v = 0n;
  for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(b[at + i]!);
  return v;
}

export function u32le(b: Uint8Array, at: number): number {
  return (b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16)) + b[at + 3]! * 0x1000000;
}

/** Big-endian unsigned integer from bytes. */
export function beToBigInt(b: Uint8Array): bigint {
  let v = 0n;
  for (const x of b) v = (v << 8n) | BigInt(x);
  return v;
}

/** Decimal string → base units (exact; rejects more fractional digits than `decimals`). */
export function toBaseUnits(amount: string, decimals: number): bigint {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(amount.trim());
  if (!m) throw new Error(`Invalid amount: ${amount}`);
  const frac = m[2] ?? "";
  if (frac.length > decimals) throw new Error(`Too many decimal places for this asset (max ${decimals})`);
  return BigInt(m[1]!) * 10n ** BigInt(decimals) + BigInt((frac + "0".repeat(decimals)).slice(0, decimals) || "0");
}

/** Reads a protobuf / Solana-style little-endian base-128 varint. */
export class Reader {
  constructor(
    readonly buf: Uint8Array,
    public pos = 0,
  ) {}
  get done() {
    return this.pos >= this.buf.length;
  }
  byte() {
    if (this.pos >= this.buf.length) throw new Error("Unexpected end of data");
    return this.buf[this.pos++]!;
  }
  bytes(n: number) {
    if (n < 0 || this.pos + n > this.buf.length) throw new Error("Unexpected end of data");
    const out = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }
  varint(): bigint {
    let v = 0n;
    let shift = 0n;
    for (let i = 0; i < 10; i++) {
      const b = this.byte();
      v |= BigInt(b & 0x7f) << shift;
      if (!(b & 0x80)) return v;
      shift += 7n;
    }
    throw new Error("Varint too long");
  }
  /** Solana compact-u16 (same encoding as a varint, at most 3 bytes). */
  shortvec(): number {
    const v = Number(this.varint());
    if (v > 0xffff) throw new Error("compact-u16 out of range");
    return v;
  }
}
