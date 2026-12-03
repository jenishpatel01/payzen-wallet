import { ApiError } from "@/lib/api/client";
import { wallets as walletsApi } from "@/lib/api/endpoints";
import type { Family } from "./chains/derive";

/**
 * Registers a phone wallet's PUBLIC addresses with PAYZEN: one account per
 * chain family (EVM covers Ethereum, Base, Arbitrum, Optimism, Polygon, BNB
 * Smart Chain and Avalanche; Solana; TRON). Never sends anything secret.
 */
export const FAMILIES: Family[] = ["evm", "solana", "tron"];
const API_FAMILY = { evm: "EVM", solana: "SOLANA", tron: "TRON" } as const;
const sameAddress = (f: Family, a: string, b: string) => (f === "evm" ? a.toLowerCase() === b.toLowerCase() : a === b);

type WalletAccounts = { id: string; accounts: { family: string; address: string }[] };

export function missingFamilies(w: Pick<WalletAccounts, "accounts">, addresses: Record<Family, string>) {
  return FAMILIES.filter((f) => !w.accounts.some((a) => a.family === f && sameAddress(f, a.address, addresses[f])));
}

/**
 * Creates the wallet with all three accounts, or, when the phrase was already
 * registered from another phone, finds that wallet and adds whatever accounts
 * it lacks. Returns the wallet id the vault is stored under.
 */
export async function registerPhoneWallet(input: { name: string; imported: boolean; addresses: Record<Family, string> }): Promise<string> {
  const { addresses } = input;
  try {
    const w = await walletsApi.create({
      name: input.name,
      kind: input.imported ? "SELF_CUSTODY_IMPORTED" : "SELF_CUSTODY_CREATED",
      connector: "payzen-mobile",
      backupConfirmed: true,
      accounts: FAMILIES.map((f) => ({ family: API_FAMILY[f], address: addresses[f] })),
    });
    return w.id;
  } catch (e) {
    if (!(e instanceof ApiError && e.code === "CONFLICT")) throw e;
    // Restoring on a new phone: the addresses are already registered to this account.
    const existing = (await walletsApi.list()).find((w) => w.accounts.some((a) => FAMILIES.some((f) => a.family === f && sameAddress(f, a.address, addresses[f]))));
    if (!existing) throw e;
    await addMissingAccounts(existing, addresses);
    return existing.id;
  }
}

/** Adds the families a wallet doesn't have yet (wallets created before multi-chain support had EVM only). */
export async function addMissingAccounts(w: WalletAccounts, addresses: Record<Family, string>) {
  const added: Family[] = [];
  for (const f of missingFamilies(w, addresses)) {
    if (w.accounts.some((a) => a.family === f)) continue; // a different address for this family: leave it alone
    try {
      await walletsApi.addAccount(w.id, { family: API_FAMILY[f], address: addresses[f] });
      added.push(f);
    } catch (e) {
      if (!(e instanceof ApiError && e.code === "CONFLICT")) throw e;
    }
  }
  return added;
}
