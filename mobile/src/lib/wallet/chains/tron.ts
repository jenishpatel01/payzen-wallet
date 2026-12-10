import { secp256k1 } from "@noble/curves/secp256k1.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { beToBigInt, concat, equalBytes, fromHex, Reader, toHex } from "./bytes";
import { tronAddressFromBytes, tronBytesFromAddress } from "./derive";
import { mismatch, type TransferIntent } from "./intent";

/**
 * TRON: the server builds `raw_data_hex` (protobuf Transaction.raw). The phone
 * decodes those exact bytes, checks them against the review, then signs
 * sha256(raw) with the account key. The id is recomputed here, never trusted.
 */
const TRANSFER_CONTRACT = 1;
const TRIGGER_SMART_CONTRACT = 31;
const MAX_EXPIRATION_MS = 24 * 3_600_000;

interface Field {
  no: number;
  wire: number;
  int?: bigint;
  bytes?: Uint8Array;
}

function fields(buf: Uint8Array): Field[] {
  const r = new Reader(buf);
  const out: Field[] = [];
  while (!r.done) {
    const tag = Number(r.varint());
    const no = tag >>> 3;
    const wire = tag & 7;
    if (wire === 0) out.push({ no, wire, int: r.varint() });
    else if (wire === 2) out.push({ no, wire, bytes: r.bytes(Number(r.varint())) });
    else if (wire === 1) out.push({ no, wire, bytes: r.bytes(8) });
    else if (wire === 5) out.push({ no, wire, bytes: r.bytes(4) });
    else throw new Error(`Unsupported protobuf wire type ${wire}`);
  }
  return out;
}
const one = (fs: Field[], no: number) => fs.filter((f) => f.no === no);
const int = (fs: Field[], no: number) => one(fs, no)[0]?.int ?? 0n;
const bytesOf = (fs: Field[], no: number) => one(fs, no)[0]?.bytes ?? new Uint8Array();

export interface DecodedTronTx {
  type: "transfer" | "trigger";
  owner: string;
  /** TRX recipient, or the token contract for triggers. */
  target: string;
  amount: bigint;
  callData: Uint8Array;
  expiration: number;
  feeLimit: bigint;
}

export function decodeTronRaw(rawHex: string): DecodedTronTx {
  const raw = fields(fromHex(rawHex));
  const contracts = one(raw, 11);
  mismatch(contracts.length === 1, "it contains more than one action");
  const c = fields(contracts[0]!.bytes!);
  mismatch(int(c, 5) === 0n, "it uses a non-default permission");
  const type = Number(int(c, 1));
  const any = fields(bytesOf(c, 2));
  const v = fields(bytesOf(any, 2));
  const owner = tronAddressFromBytes(bytesOf(v, 1));
  const base = { owner, expiration: Number(int(raw, 8)), feeLimit: int(raw, 18) };
  if (type === TRANSFER_CONTRACT) return { ...base, type: "transfer", target: tronAddressFromBytes(bytesOf(v, 2)), amount: int(v, 3), callData: new Uint8Array() };
  if (type === TRIGGER_SMART_CONTRACT) {
    mismatch(int(v, 5) === 0n && one(v, 6).length === 0, "it also sends TRC-10 tokens");
    return { ...base, type: "trigger", target: tronAddressFromBytes(bytesOf(v, 2)), amount: int(v, 3), callData: bytesOf(v, 4) };
  }
  throw new Error(`Unsupported TRON contract type ${type}`);
}

const word = (v: bigint) => v.toString(16).padStart(64, "0");
/** transfer(address,uint256) with the 20-byte (no 0x41 prefix) recipient. */
export function trc20TransferData(to: string, amount: bigint) {
  return fromHex(`a9059cbb${toHex(tronBytesFromAddress(to).subarray(1)).padStart(64, "0")}${word(amount)}`);
}

export function tronTxId(rawHex: string) {
  return toHex(sha256(fromHex(rawHex)));
}

export function checkTronIntent(u: Record<string, unknown>, intent: TransferIntent, now = Date.now()) {
  const rawHex = String(u.raw_data_hex ?? "");
  const tx = decodeTronRaw(rawHex);
  mismatch(tx.owner === intent.from, "it's from a different account");
  mismatch(tx.expiration > now && tx.expiration <= now + MAX_EXPIRATION_MS, "its expiry time is invalid");
  if (u.txID !== undefined) mismatch(String(u.txID).toLowerCase() === tronTxId(rawHex), "its id doesn't match its contents");
  if (intent.token) {
    mismatch(tx.type === "trigger", "it isn't a token transfer");
    mismatch(tx.target === intent.token.contract, "it calls a different token contract");
    mismatch(tx.amount === 0n, "it also sends TRX");
    mismatch(equalBytes(tx.callData, trc20TransferData(intent.to, intent.amountBase)), "the token recipient or amount differs");
    if (intent.maxFeeBase != null) mismatch(tx.feeLimit <= intent.maxFeeBase, "the energy fee limit is higher than reviewed");
  } else {
    mismatch(tx.type === "transfer", "it isn't a TRX transfer");
    mismatch(tx.target === intent.to, "the recipient differs");
    mismatch(tx.amount === intent.amountBase, "the amount differs");
  }
}

/**
 * Signs a 32-byte digest as it is, with the recovery id (noble-curves 2 hashes the message with
 * sha256 unless told not to, which would sign the wrong bytes).
 */
function signDigest(digest: Uint8Array, privateKey: Uint8Array) {
  const raw = secp256k1.sign(digest, privateKey, { lowS: true, prehash: false, format: "recovered" });
  const sig = secp256k1.Signature.fromBytes(raw, "recovered");
  if (sig.recovery === undefined) throw new Error("signature has no recovery id");
  return { r: sig.r, s: sig.s, recovery: sig.recovery, recoverPublicKey: (hash: Uint8Array) => sig.recoverPublicKey(hash) };
}

/** Signs sha256(raw_data). Returns the JSON transaction the backend expects. */
export function signTron(privateKey: Uint8Array, u: Record<string, unknown>) {
  const rawHex = String(u.raw_data_hex).toLowerCase();
  const id = tronTxId(rawHex);
  const sig = signDigest(fromHex(id), privateKey);
  // r || s || v, with v = 27 + recovery (TronWeb's format).
  const signature = `${sig.r.toString(16).padStart(64, "0")}${sig.s.toString(16).padStart(64, "0")}${(27 + sig.recovery).toString(16)}`;
  // The signer must be the account that owns the transaction.
  const recovered = sig.recoverPublicKey(fromHex(id)).toBytes(false);
  const signer = tronAddressFromBytes(concat(new Uint8Array([0x41]), keccak_256(recovered.subarray(1)).subarray(12)));
  mismatch(signer === decodeTronRaw(rawHex).owner, "it's from a different account");
  return JSON.stringify({ txID: id, raw_data: u.raw_data, raw_data_hex: rawHex, signature: [signature], visible: false });
}

/** TIP-191 message signature (ownership proofs). */
export function signTronMessage(privateKey: Uint8Array, message: string) {
  const msg = new TextEncoder().encode(message);
  const digest = keccak_256(concat(new TextEncoder().encode(`\x19TRON Signed Message:\n${msg.length}`), msg));
  const sig = signDigest(digest, privateKey);
  return `0x${sig.r.toString(16).padStart(64, "0")}${sig.s.toString(16).padStart(64, "0")}${(27 + sig.recovery).toString(16)}`;
}

export const __test = { beToBigInt };
