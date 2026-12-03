import type { Family } from "./derive";

/**
 * What the user reviewed on screen. Before anything is signed, the phone
 * decodes the transaction the server prepared and checks it against this,
 * independently of the server: a compromised or buggy backend can't get a
 * different recipient, amount, token, chain or a larger fee signed.
 */
export interface TransferIntent {
  family: Family;
  /** The account on this phone that signs. */
  from: string;
  to: string;
  amountBase: bigint;
  /** null = the network's native asset. */
  token: { contract: string; decimals: number } | null;
  /** EVM only: the network's chain id. */
  chainId?: number | null;
  /** The worst-case fee shown on the review screen, in the native asset's base units. */
  maxFeeBase?: bigint | null;
}

export class IntentMismatchError extends Error {
  constructor(readonly reason: string) {
    super(`This transaction doesn't match what you reviewed: ${reason}. Nothing was signed.`);
    this.name = "IntentMismatchError";
  }
}

export function mismatch(cond: boolean, reason: string): asserts cond {
  if (!cond) throw new IntentMismatchError(reason);
}
