import { b58, tronBase58check } from "./wallet/chains/bytes";

/** Pure recipient format checks (instant feedback before the backend validates and resolves). */
const EVM = /^0x[a-fA-F0-9]{40}$/;
const B58 = /^[1-9A-HJ-NP-Za-km-z]+$/;
const BTC = /^(bc1[a-z0-9]{25,62}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/;
const USERNAME = /^@[a-z0-9_.]{3,20}$/i;

export type RecipientFamily = "evm" | "solana" | "tron" | "bitcoin";

/** Chain family of a network id ("tron-nile" → tron, "solana-devnet" → solana, everything else EVM). */
export function familyOfNetwork(networkId: string): RecipientFamily {
  if (networkId.startsWith("solana")) return "solana";
  if (networkId.startsWith("tron")) return "tron";
  if (networkId.startsWith("bitcoin")) return "bitcoin";
  return "evm";
}

/** 32-byte ed25519 public key in base58. */
export function isSolanaAddress(v: string) {
  if (!B58.test(v) || v.length < 32 || v.length > 44) return false;
  try {
    return b58.decode(v).length === 32;
  } catch {
    return false;
  }
}

/** Base58Check, 21 bytes starting 0x41 ("T…"). The checksum catches typos. */
export function isTronAddress(v: string) {
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(v)) return false;
  try {
    const b = tronBase58check.decode(v);
    return b.length === 21 && b[0] === 0x41;
  } catch {
    return false;
  }
}

/** What kind of address this looks like, to explain cross-chain mistakes. */
function kindOf(v: string): string | null {
  if (EVM.test(v)) return "an EVM (0x…) address";
  if (isTronAddress(v)) return "a TRON address";
  if (isSolanaAddress(v)) return "a Solana address";
  if (BTC.test(v)) return "a Bitcoin address";
  return null;
}

export function checkRecipientFormat(value: string, family: string): string | null {
  const v = value.trim();
  if (!v) return null;
  if (USERNAME.test(v)) return null;
  const other = kindOf(v);
  if (family === "evm" && !EVM.test(v)) return other ? `That's ${other}. This network uses 0x… addresses.` : "Not a valid address for this network.";
  if (family === "solana" && !isSolanaAddress(v)) return other ? `That's ${other}. Solana uses a different format.` : "Not a valid Solana address.";
  if (family === "tron" && !isTronAddress(v)) return other ? `That's ${other}. TRON addresses start with T.` : /^T/.test(v) ? "Not a valid TRON address. Check for a typo: the checksum doesn't match." : "Not a valid TRON address.";
  if (family === "bitcoin" && !BTC.test(v)) return "Not a valid Bitcoin address.";
  return null;
}
