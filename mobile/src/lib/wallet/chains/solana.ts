import { ed25519 } from "@noble/curves/ed25519";
import { sha256 } from "@noble/hashes/sha2";
import { b58, b64, concat, equalBytes, Reader, u32le, u64le } from "./bytes";
import { mismatch, type TransferIntent } from "./intent";

/**
 * Solana: the server compiles the message; the phone parses those exact bytes,
 * checks every instruction against the review, and signs the message with the
 * account's ed25519 key. Unknown programs and address-lookup tables are refused.
 */
export const SYSTEM_PROGRAM = "11111111111111111111111111111111";
export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const SYSTEM_TRANSFER = 2;
const TOKEN_TRANSFER_CHECKED = 12;

export interface ParsedMessage {
  version: "legacy" | 0;
  numRequiredSignatures: number;
  accounts: string[];
  instructions: { program: string; accounts: string[]; data: Uint8Array }[];
}

export function parseMessage(message: Uint8Array): ParsedMessage {
  const r = new Reader(message);
  let version: ParsedMessage["version"] = "legacy";
  if (message[0]! & 0x80) {
    const v = r.byte() & 0x7f;
    mismatch(v === 0, "unsupported Solana message version");
    version = 0;
  }
  const numRequiredSignatures = r.byte();
  r.byte(); // read-only signed
  r.byte(); // read-only unsigned
  const accounts = Array.from({ length: r.shortvec() }, () => b58.encode(r.bytes(32)));
  r.bytes(32); // recent blockhash
  const instructions = Array.from({ length: r.shortvec() }, () => {
    const program = accounts[r.byte()];
    const idx = Array.from({ length: r.shortvec() }, () => accounts[r.byte()]);
    const data = r.bytes(r.shortvec());
    mismatch(program !== undefined && idx.every((a) => a !== undefined), "it references accounts outside the message");
    return { program: program!, accounts: idx as string[], data };
  });
  if (version === 0) mismatch(r.shortvec() === 0, "it uses address lookup tables");
  mismatch(r.done, "it has trailing data");
  return { version, numRequiredSignatures, accounts, instructions };
}

function onCurve(bytes: Uint8Array) {
  try {
    ed25519.ExtendedPoint.fromHex(bytes);
    return true;
  } catch {
    return false;
  }
}

/** Program-derived address (same algorithm as the runtime's find_program_address). */
export function findProgramAddress(seeds: Uint8Array[], programId: string): string {
  const program = b58.decode(programId);
  const marker = new TextEncoder().encode("ProgramDerivedAddress");
  for (let bump = 255; bump >= 0; bump--) {
    const h = sha256(concat(...seeds, new Uint8Array([bump]), program, marker));
    if (!onCurve(h)) return b58.encode(h);
  }
  throw new Error("No program address found");
}

export const associatedTokenAddress = (owner: string, mint: string) => findProgramAddress([b58.decode(owner), b58.decode(TOKEN_PROGRAM), b58.decode(mint)], ATA_PROGRAM);

export function checkSolanaIntent(u: Record<string, unknown>, intent: TransferIntent) {
  const message = b64.decode(String(u.messageBase64 ?? ""));
  const m = parseMessage(message);
  mismatch(m.numRequiredSignatures === 1 && m.accounts[0] === intent.from, "it needs a different signer");
  for (const ix of m.instructions) mismatch([SYSTEM_PROGRAM, TOKEN_PROGRAM, ATA_PROGRAM].includes(ix.program), "it calls an unexpected program");

  if (!intent.token) {
    mismatch(m.instructions.length === 1, "it contains extra instructions");
    const ix = m.instructions[0]!;
    mismatch(ix.program === SYSTEM_PROGRAM && ix.data.length === 12 && u32le(ix.data, 0) === SYSTEM_TRANSFER, "it isn't a SOL transfer");
    mismatch(ix.accounts[0] === intent.from && ix.accounts[1] === intent.to, "the recipient differs");
    mismatch(u64le(ix.data, 4) === intent.amountBase, "the amount differs");
    return;
  }

  const mint = intent.token.contract;
  const destAta = associatedTokenAddress(intent.to, mint);
  const sourceAta = associatedTokenAddress(intent.from, mint);
  const transfers = m.instructions.filter((ix) => ix.program === TOKEN_PROGRAM);
  mismatch(transfers.length === 1, "it contains more than one token instruction");
  const t = transfers[0]!;
  mismatch(t.data.length === 10 && t.data[0] === TOKEN_TRANSFER_CHECKED, "it isn't a checked token transfer");
  const [source, tMint, dest, authority] = t.accounts;
  mismatch(source === sourceAta && authority === intent.from, "it moves tokens from a different account");
  mismatch(tMint === mint && t.data[9] === intent.token.decimals, "it's for a different token");
  mismatch(dest === destAta, "the recipient differs");
  mismatch(u64le(t.data, 1) === intent.amountBase, "the amount differs");
  // Only allowed extra: creating the recipient's token account (idempotent), paid by the sender.
  for (const ix of m.instructions.filter((x) => x.program === ATA_PROGRAM)) {
    mismatch(ix.data.length <= 1 && (ix.data[0] ?? 0) <= 1, "it calls the token-account program unexpectedly");
    const [payer, ata, owner, aMint] = ix.accounts;
    mismatch(payer === intent.from && ata === destAta && owner === intent.to && aMint === mint, "it creates an unexpected token account");
  }
  mismatch(m.instructions.every((ix) => ix.program !== SYSTEM_PROGRAM), "it also moves SOL");
}

/** Signs the prepared message bytes. Returns the base64 wire transaction (one signature). */
export function signSolana(secret: Uint8Array, u: Record<string, unknown>) {
  const message = b64.decode(String(u.messageBase64));
  const m = parseMessage(message);
  const pub = ed25519.getPublicKey(secret);
  mismatch(m.numRequiredSignatures === 1 && equalBytes(b58.decode(m.accounts[0]!), pub), "it needs a different signer");
  const sig = ed25519.sign(message, secret);
  return b64.encode(concat(new Uint8Array([1]), sig, message));
}

export function signSolanaMessage(secret: Uint8Array, message: string) {
  return b58.encode(ed25519.sign(new TextEncoder().encode(message), secret));
}
