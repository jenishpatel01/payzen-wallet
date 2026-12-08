import { generateMnemonic, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { mnemonicToAccount } from "viem/accounts";
import type { Hex } from "viem";
import { checkEvmTransaction, type SigningIntent } from "./intent";
import { VaultError } from "./vault-crypto";

/**
 * Recovery phrases and EVM signing, using audited libraries only
 * (@scure/bip39 for BIP-39, viem for BIP-32/44 derivation and signing).
 * Same derivation as the PAYZEN mobile app and backend tests:
 * m/44'/60'/0'/0/0.
 */

/** A new 12-word phrase from the browser's CSPRNG. */
export const createPhrase = () => generateMnemonic(wordlist, 128);

export const normalisePhrase = (s: string) => s.trim().toLowerCase().split(/\s+/).filter(Boolean).join(" ");

export function isValidPhrase(s: string) {
  const p = normalisePhrase(s);
  const n = p.split(" ").length;
  return (n === 12 || n === 24) && validateMnemonic(p, wordlist);
}

export const evmAddressForPhrase = (phrase: string) => mnemonicToAccount(normalisePhrase(phrase)).address;

/** The unsigned EVM transaction exactly as POST /transactions/prepare returns it. */
export interface UnsignedEvmTx {
  family?: "evm";
  chainId: number;
  from: string;
  to: string;
  value: string;
  data?: string;
  nonce: number;
  gas: string;
  type: "eip1559" | "legacy";
  maxFeePerGas?: string;
  maxPriorityFeePerGas?: string;
  gasPrice?: string;
}

/**
 * Signs the backend-prepared transaction without changing any field, but only after checking it
 * against what the user asked for (`intent`: recipient, amount, token, chain, fee ceiling; see
 * ./intent.ts). Refuses if the phrase doesn't control `from` or if `from` isn't the account the
 * user reviewed. The backend then verifies the signed bytes against its intent before broadcasting.
 */
export async function signEvmWithPhrase(phrase: string, u: UnsignedEvmTx, expectedFrom: string, intent: SigningIntent): Promise<Hex> {
  checkEvmTransaction(u as unknown as Record<string, unknown>, intent);
  const account = mnemonicToAccount(normalisePhrase(phrase));
  const me = account.address.toLowerCase();
  if (String(u.from).toLowerCase() !== me || expectedFrom.toLowerCase() !== me)
    throw new VaultError("ACCOUNT_MISMATCH", "This transaction is for a different account than the wallet you unlocked.");
  if (!Number.isInteger(Number(u.chainId)) || Number(u.chainId) <= 0) throw new VaultError("CORRUPT", "The prepared transaction has no valid chain id.");
  const base = { chainId: Number(u.chainId), to: u.to as Hex, value: BigInt(u.value ?? "0"), data: (u.data ?? "0x") as Hex, nonce: Number(u.nonce), gas: BigInt(u.gas) };
  return u.type === "legacy"
    ? account.signTransaction({ ...base, type: "legacy", gasPrice: BigInt(u.gasPrice ?? "0") })
    : account.signTransaction({ ...base, type: "eip1559", maxFeePerGas: BigInt(u.maxFeePerGas ?? "0"), maxPriorityFeePerGas: BigInt(u.maxPriorityFeePerGas ?? "0") });
}

/** EIP-191 signature over a server challenge (ownership proof; authorises no transfer). */
export const signMessageWithPhrase = (phrase: string, message: string) => mnemonicToAccount(normalisePhrase(phrase)).signMessage({ message });
