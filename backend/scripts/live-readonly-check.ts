/**
 * Live, READ-ONLY check of every enabled testnet through the production adapters
 * and provider pool. Never signs or broadcasts.
 *
 * Per network:
 *   - endpoint identity pin (EVM eth_chainId, Solana genesis hash, TRON block-0 id),
 *   - latest block / slot and latency,
 *   - a native balance read of a public address,
 *   - a fee read (EVM eth_feeHistory; TRON chain parameters through a locally built, unsigned TRX transfer),
 *   - on-chain metadata of every verified token in the registry (decimals and symbol must match).
 *
 *   npm run check:live            # all networks with RPC_URLS_<ID> configured
 *   npm run check:live -- tron-nile avalanche-fuji
 */
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { EvmAdapter } from "../src/modules/chains/evm.adapter.js";
import { SolanaAdapter } from "../src/modules/chains/solana.adapter.js";
import { TronAdapter } from "../src/modules/chains/tron.adapter.js";
import type { ChainAdapter, NetworkRef } from "../src/modules/chains/chain.types.js";
import { NETWORK_REGISTRY } from "../src/modules/chains/network-registry.js";
import { cleanTokenText } from "../src/modules/chains/token-registry.service.js";
import { loadEnv } from "../src/config/env.js";
import { TOKENS } from "../prisma/seed.js";

if (existsSync(".env")) loadEnvFile(".env");
const env = loadEnv();
const adapters: Record<string, ChainAdapter> = {
  EVM: new EvmAdapter(env.rpcUrls, env.RPC_TIMEOUT_MS),
  SOLANA: new SolanaAdapter(env.rpcUrls, env.RPC_TIMEOUT_MS),
  TRON: new TronAdapter(env.rpcUrls, env.RPC_TIMEOUT_MS, { apiKey: env.TRONGRID_API_KEY }),
};
// Public addresses only: the EVM burn sink, Solana's System Program, and Nile's USDT contract.
const PROBE: Record<string, string> = { EVM: "0x000000000000000000000000000000000000dEaD", SOLANA: "11111111111111111111111111111111", TRON: "TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf" };
const only = process.argv.slice(2);
let failed = 0;

for (const n of NETWORK_REGISTRY.filter((x) => x.isTestnet && x.enabled && (!only.length || only.includes(x.id)))) {
  const pad = n.id.padEnd(18);
  if (!env.rpcUrls[n.id]) {
    console.log(`${pad} SKIP no ${"RPC_URLS_"}${n.id.toUpperCase().replace(/-/g, "_")} configured`);
    continue;
  }
  const ref: NetworkRef = { id: n.id, family: n.family, chainId: n.chainId, isTestnet: true, nativeSymbol: n.native.symbol, nativeDecimals: n.native.decimals, requiredConfirmations: n.requiredConfirmations, avgBlockSeconds: n.avgBlockSeconds };
  const adapter = adapters[n.family]!;
  const notes: string[] = [];
  try {
    const h = await adapter.health(ref);
    const misconfigured = h.providers?.filter((p) => p.state === "misconfigured") ?? [];
    if (!h.ok) throw new Error(`health: ${h.error}${misconfigured.length ? ` (identity mismatch: ${misconfigured.map((p) => `${p.endpoint}: ${p.lastError}`).join("; ")})` : ""}`);
    notes.push(`block=${h.latestBlock}`, `latency=${h.latencyMs}ms`, `providers=${h.providers?.length ?? 1}${h.quorumCapable ? " (quorum)" : ""}`, "identity=pinned");

    const bal = await adapter.getBalance(ref, { id: "native", symbol: n.native.symbol, decimals: n.native.decimals, kind: "NATIVE", contractAddress: null }, PROBE[n.family]!);
    notes.push(`balanceRead@${bal.atBlock}`);

    if (n.family === "EVM") {
      const hist = await (adapter as EvmAdapter).client(ref).getFeeHistory({ blockCount: 5, rewardPercentiles: [50], blockTag: "latest" });
      notes.push(`baseFee=${hist.baseFeePerGas.at(-1)}`);
    } else if (n.family === "TRON") {
      // Builds (never signs) a TRX transfer: proves reference-block, encoding and resource reads against the live node.
      const p = await adapter.prepareTransfer(ref, { from: PROBE.TRON!, to: "TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL", asset: { id: "native", symbol: "TRX", decimals: 6, kind: "NATIVE", contractAddress: null }, amount: 1n, speed: "standard" });
      notes.push(`unsignedTx=${String(p.unsignedTx.txID).slice(0, 10)}… bandwidth=${p.chosen.params.bandwidthBytes}B`);
    }

    for (const t of TOKENS.filter((x) => x.networkId === n.id)) {
      const meta = await adapter.readTokenMetadata!(ref, t.contractAddress);
      if (!meta.isContract) throw new Error(`${t.symbol}: no contract at ${t.contractAddress}`);
      if (meta.decimals !== t.decimals) throw new Error(`${t.symbol}: decimals ${meta.decimals} on-chain, ${t.decimals} in registry`);
      const sym = cleanTokenText(meta.symbol, 16);
      if (sym && sym.toUpperCase() !== t.symbol.toUpperCase()) throw new Error(`${t.symbol}: symbol "${sym}" on-chain`);
      notes.push(`${t.symbol}=ok(${meta.decimals}dp${sym ? "" : ", no on-chain symbol"})`);
    }
    console.log(`${pad} OK   ${notes.join(" ")}`);
  } catch (err) {
    failed++;
    console.log(`${pad} FAIL ${(err as Error).message.split("\n")[0]}`);
  }
}
console.log(`\nChecked at ${new Date().toISOString()}. Read-only: nothing was signed or broadcast.`);
process.exit(failed ? 1 : 0);
