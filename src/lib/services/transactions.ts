import type { NetworkId, Transaction, TxDirection } from "@/lib/types";
import { getAsset, getNetwork } from "@/lib/data/catalog";
import { CONTACTS } from "@/lib/data/account";

/**
 * Transaction service: API boundary.
 *
 * SIMULATED: nothing here touches a blockchain. `submitTransfer` creates a
 * pending record and `awaitConfirmation` resolves it after a delay. A real
 * implementation would build the transaction, hand it to a secure signer
 * (hardware / secure enclave / MPC) and poll the network. Never sign here.
 */
export const SIMULATED_NETWORK = true;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type FeeSpeed = "slow" | "standard" | "fast";

export interface FeeOption {
  speed: FeeSpeed;
  feeUsd: number;
  feeNative: number;
  etaSeconds: number;
}

const BASE_FEE_USD: Record<NetworkId, number> = {
  ethereum: 1.6,
  base: 0.012,
  arbitrum: 0.06,
  polygon: 0.004,
  solana: 0.0005,
  bitcoin: 2.1,
  bnb: 0.06,
  optimism: 0.02,
  avalanche: 0.05,
  tron: 0.9,
};

export async function estimateFees(network: NetworkId): Promise<FeeOption[]> {
  await wait(420);
  const net = getNetwork(network);
  const native = getAsset(net.nativeSymbol);
  const base = BASE_FEE_USD[network];
  const mk = (speed: FeeSpeed, mult: number, etaMult: number): FeeOption => {
    const feeUsd = base * mult;
    return { speed, feeUsd, feeNative: native.priceUsd ? feeUsd / native.priceUsd : 0, etaSeconds: net.avgConfirmSeconds * etaMult };
  };
  return [mk("slow", 0.7, 3), mk("standard", 1, 1.4), mk("fast", 1.5, 1)];
}

export type AddressCheck =
  | { ok: true; kind: "address" | "handle"; address: string; label?: string; warning?: string }
  | { ok: false; reason: string };

const EVM = /^0x[a-fA-F0-9]{40}$/;
const SOL = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const BTC = /^(bc1[a-z0-9]{25,62}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/;

/** Validates an address or resolves a PAYZEN @handle for the selected network. */
export function checkRecipient(input: string, network: NetworkId): AddressCheck {
  const value = input.trim();
  if (!value) return { ok: false, reason: "Enter an address or @username" };

  if (value.startsWith("@")) {
    const handle = value.slice(1).toLowerCase();
    const contact = CONTACTS.find((c) => c.handle?.toLowerCase() === handle);
    if (!contact) return { ok: false, reason: `No PAYZEN identity found for ${value}` };
    const warning =
      contact.network !== network
        ? `${contact.name} usually receives on ${getNetwork(contact.network).name}. Make sure they can receive on ${getNetwork(network).name}.`
        : undefined;
    return { ok: true, kind: "handle", address: contact.address, label: contact.name, warning };
  }

  const kind = getNetwork(network).kind;
  const valid = kind === "evm" ? EVM.test(value) : kind === "solana" ? SOL.test(value) : BTC.test(value);
  if (!valid) {
    if (EVM.test(value) && kind !== "evm") return { ok: false, reason: `That is an EVM address. ${getNetwork(network).name} uses a different format.` };
    return { ok: false, reason: `Not a valid ${getNetwork(network).name} address` };
  }
  const known = CONTACTS.find((c) => c.address.toLowerCase() === value.toLowerCase());
  if (known) return { ok: true, kind: "address", address: value, label: known.name };

  // Address-poisoning guard: same first/last characters as a known contact but a different address.
  const lookalike = CONTACTS.find(
    (c) => c.address.slice(0, 6).toLowerCase() === value.slice(0, 6).toLowerCase() && c.address.slice(-4).toLowerCase() === value.slice(-4).toLowerCase(),
  );
  return {
    ok: true,
    kind: "address",
    address: value,
    warning: lookalike
      ? `This address looks like ${lookalike.name}'s but is different. Check every character.`
      : "First time sending to this address. Double-check it before you confirm.",
  };
}

export interface TransferDraft {
  walletId: string;
  network: NetworkId;
  symbol: string;
  amount: number;
  recipient: string;
  recipientLabel?: string;
  fee: FeeOption;
  note?: string;
  direction?: TxDirection;
  toSymbol?: string;
  toAmount?: number;
}

const randomHash = () => {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return `0x${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
};

/** Creates a pending (simulated) transaction record. */
export async function submitTransfer(draft: TransferDraft): Promise<Transaction> {
  await wait(900);
  const asset = getAsset(draft.symbol);
  return {
    id: `tx-${Date.now().toString(36)}`,
    hash: randomHash(),
    walletId: draft.walletId,
    direction: draft.direction ?? "out",
    status: "pending",
    network: draft.network,
    symbol: draft.symbol,
    amount: draft.amount,
    toSymbol: draft.toSymbol,
    toAmount: draft.toAmount,
    counterparty: draft.recipient,
    counterpartyLabel: draft.recipientLabel,
    feeUsd: draft.fee.feeUsd,
    usdValue: draft.amount * asset.priceUsd,
    timestamp: new Date().toISOString(),
    note: draft.note,
    category: draft.direction === "swap" ? "DeFi" : "Payments",
  };
}

export type ConfirmationResult = { status: "confirmed" } | { status: "failed"; reason: string; code: string };

/**
 * Resolves a pending transaction. `forceFailure` exists only so the failure
 * experience can be reviewed in the demo.
 */
export async function awaitConfirmation(tx: Transaction, opts: { forceFailure?: boolean } = {}): Promise<ConfirmationResult> {
  const net = getNetwork(tx.network);
  await wait(Math.min(3200, 1400 + net.avgConfirmSeconds * 20));
  if (opts.forceFailure) {
    return {
      status: "failed",
      code: "FEE_TOO_LOW",
      reason: `The ${net.name} network rejected the transaction because the fee was below the current minimum. No funds left your wallet.`,
    };
  }
  return { status: "confirmed" };
}
