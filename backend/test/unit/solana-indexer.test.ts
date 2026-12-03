import { getBase58Decoder } from "@solana/kit";
import { describe, expect, it } from "vitest";
import type { NetworkRef } from "../../src/modules/chains/chain.types.js";
import { SolanaAdapter } from "../../src/modules/chains/solana.adapter.js";

/** Solana incoming-transfer scanning against a scripted RPC (MOCKED). */

const DEVNET: NetworkRef = { id: "solana-devnet", family: "SOLANA", chainId: null, isTestnet: true, nativeSymbol: "SOL", nativeDecimals: 9, requiredConfirmations: 32, avgBlockSeconds: 1 };
const OWNER = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const SENDER = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
const MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
/** Real-format signatures: base58 of 64 bytes. */
const sig = (n: number) => getBase58Decoder().decode(new Uint8Array(64).fill(n + 1));

interface ParsedTx {
  slot: number;
  err?: unknown;
  keys: string[];
  pre: number[];
  post: number[];
  preTok?: { accountIndex: number; mint: string; owner: string; uiTokenAmount: { amount: string } }[];
  postTok?: { accountIndex: number; mint: string; owner: string; uiTokenAmount: { amount: string } }[];
}

function rpc(txs: Map<string, ParsedTx>, order: string[], statuses: Record<string, unknown> = {}) {
  const r = <T>(v: T) => ({ send: async () => v });
  return {
    getSignaturesForAddress: (_a: string, o: { until?: string; limit: number; before?: string }) => {
      let list = [...order];
      if (o.before) list = list.slice(list.indexOf(o.before) + 1);
      if (o.until) list = list.slice(0, list.indexOf(o.until) === -1 ? list.length : list.indexOf(o.until));
      return r(list.slice(0, o.limit).map((s) => ({ signature: s, slot: BigInt(txs.get(s)!.slot), err: txs.get(s)!.err ?? null })));
    },
    getTransaction: (s: string) => {
      const t = txs.get(s)!;
      return r({
        transaction: { message: { accountKeys: t.keys.map((pubkey) => ({ pubkey })) } },
        meta: { preBalances: t.pre, postBalances: t.post, preTokenBalances: t.preTok ?? [], postTokenBalances: t.postTok ?? [] },
      });
    },
    getSignatureStatuses: (sigs: string[]) => r({ value: sigs.map((s) => statuses[s] ?? null) }),
  };
}

describe("Solana address scanning", () => {
  const txs = new Map<string, ParsedTx>([
    // newest first in `order`
    [sig(3), { slot: 300, keys: [SENDER, OWNER, "Ata1"], pre: [9e9, 0, 0], post: [8e9, 0, 0], preTok: [{ accountIndex: 2, mint: MINT, owner: OWNER, uiTokenAmount: { amount: "1000" } }], postTok: [{ accountIndex: 2, mint: MINT, owner: OWNER, uiTokenAmount: { amount: "6000" } }] }],
    [sig(2), { slot: 200, keys: [OWNER, SENDER], pre: [5e9, 0], post: [4e9, 1e9], err: null }], // outgoing: owner pays the fee
    [sig(1), { slot: 100, keys: [SENDER, OWNER], pre: [5e9, 1], post: [3e9, 2e9 + 1] }],
    [sig(0), { slot: 50, keys: [SENDER, OWNER], pre: [5e9, 0], post: [4e9, 0], err: { InstructionError: [0, "Custom"] } }],
  ]);
  const order = [sig(3), sig(2), sig(1), sig(0)];
  const adapter = (statuses: Record<string, unknown> = {}) => new SolanaAdapter({}, 1000, () => rpc(txs, order, statuses) as never);

  it("finds incoming SOL and SPL transfers from the transactions' own balance records, oldest first", async () => {
    const r = await adapter().scanAddress(DEVNET, OWNER, null, new Set([MINT]), 50);
    expect(r.newest).toBe(sig(3));
    expect(r.gap).toBe(false);
    expect(r.transfers).toEqual([
      expect.objectContaining({ txHash: sig(1), eventIndex: -1, contract: null, amount: 2_000_000_000n, from: SENDER, to: OWNER, blockNumber: 100n }),
      expect.objectContaining({ txHash: sig(3), eventIndex: 2, contract: MINT, amount: 5000n, from: SENDER }),
    ]);
  });

  it("skips failed transactions, outgoing ones and unregistered mints", async () => {
    const r = await adapter().scanAddress(DEVNET, OWNER, null, new Set(), 50);
    expect(r.transfers.map((t) => t.txHash)).toEqual([sig(1)]);
  });

  it("continues from the last signature seen", async () => {
    const r = await adapter().scanAddress(DEVNET, OWNER, sig(1), new Set([MINT]), 50);
    expect(r.transfers.map((t) => t.txHash)).toEqual([sig(3)]);
    expect(r.newest).toBe(sig(3));
  });

  it("reports finality from signature status, and an unknown signature as orphaned after a while", async () => {
    const a = adapter({ [sig(1)]: { confirmationStatus: "finalized", err: null }, [sig(3)]: { confirmationStatus: "confirmed", err: null } });
    expect(await a.transferFinality(DEVNET, { txHash: sig(1), firstSeenAt: new Date() })).toBe("final");
    expect(await a.transferFinality(DEVNET, { txHash: sig(3), firstSeenAt: new Date() })).toBe("pending");
    expect(await a.transferFinality(DEVNET, { txHash: sig(2), firstSeenAt: new Date() })).toBe("pending");
    expect(await a.transferFinality(DEVNET, { txHash: sig(2), firstSeenAt: new Date(Date.now() - 10 * 60_000) })).toBe("orphaned");
  });
});
