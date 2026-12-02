/**
 * Live, READ-ONLY smoke check of every enabled testnet through the production adapters:
 * latest block/slot, native balance of a well-known address, and an EVM fee estimate
 * (eth_feeHistory). Never signs or broadcasts.
 *   npm run check:live
 */
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { EvmAdapter } from "../src/modules/chains/evm.adapter.js";
import { SolanaAdapter } from "../src/modules/chains/solana.adapter.js";
import { loadEnv } from "../src/config/env.js";
import { NETWORKS } from "../prisma/seed.js";

if (existsSync(".env")) loadEnvFile(".env");
const env = loadEnv();
const evm = new EvmAdapter(env.rpcUrls, env.RPC_TIMEOUT_MS);
const sol = new SolanaAdapter(env.rpcUrls, env.RPC_TIMEOUT_MS);
// Public addresses only: the zero-address burn sink (EVM) and the System Program (Solana).
const PROBE = { EVM: "0x000000000000000000000000000000000000dEaD", SOLANA: "11111111111111111111111111111111" } as const;

for (const n of NETWORKS.filter((x) => x.isTestnet && x.enabled)) {
  const ref = { id: n.id, family: n.family, chainId: n.chainId, isTestnet: true, nativeSymbol: n.native.symbol, nativeDecimals: n.native.decimals, requiredConfirmations: n.requiredConfirmations, avgBlockSeconds: n.avgBlockSeconds };
  const asset = { id: "native", symbol: n.native.symbol, decimals: n.native.decimals, kind: "NATIVE" as const, contractAddress: null };
  if (!env.rpcUrls[n.id]) {
    console.log(`${n.id.padEnd(18)} SKIP (no RPC_URLS_ configured)`);
    continue;
  }
  try {
    const adapter = n.family === "EVM" ? evm : sol;
    const h = await adapter.health(ref);
    const bal = await adapter.getBalance(ref, asset, PROBE[n.family as "EVM" | "SOLANA"]);
    let fee = "";
    if (n.family === "EVM") {
      const c = evm.client(ref);
      const chainId = await c.getChainId();
      if (chainId !== n.chainId) throw new Error(`RPC reports chainId ${chainId}, expected ${n.chainId}`);
      const hist = await c.getFeeHistory({ blockCount: 5, rewardPercentiles: [50], blockTag: "latest" });
      fee = ` baseFee=${hist.baseFeePerGas.at(-1)} chainId=${chainId}`;
    }
    console.log(`${n.id.padEnd(18)} OK   block=${h.latestBlock} latency=${h.latencyMs}ms balanceRead@${bal.atBlock}${fee}`);
  } catch (err) {
    console.log(`${n.id.padEnd(18)} FAIL ${(err as Error).message.split("\n")[0]}`);
  }
}
