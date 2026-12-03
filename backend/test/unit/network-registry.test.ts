import { describe, expect, it } from "vitest";
import { assertRegistryConsistent, NETWORK_REGISTRY, networkDefinition, rpcEnvVar, type NetworkDefinition } from "../../src/modules/chains/network-registry.js";
import { supportLevel } from "../../src/modules/chains/chains.service.js";
import { parseRpcUrls } from "../../src/config/env.js";
import { assertTokensConsistent, TOKENS } from "../../prisma/seed.js";
import { cleanTokenText, tokenStandard } from "../../src/modules/chains/token-registry.service.js";

const def = (id: string) => {
  const d = networkDefinition(id);
  if (!d) throw new Error(`missing ${id}`);
  return d;
};

describe("network registry", () => {
  it("is internally consistent (unique ids and chain ids, EVM ⇔ chain id)", () => {
    expect(() => assertRegistryConsistent()).not.toThrow();
  });

  it("keeps every mainnet disabled and planned", () => {
    const mains = NETWORK_REGISTRY.filter((n) => !n.isTestnet);
    expect(mains.length).toBeGreaterThan(0);
    for (const n of mains) {
      expect(n.enabled, n.id).toBe(false);
      expect(n.integrationStatus, n.id).toBe("PLANNED");
    }
  });

  it("rejects a registry that would enable a mainnet or duplicate a chain id", () => {
    const eth = def("ethereum");
    expect(() => assertRegistryConsistent([{ ...eth, enabled: true }])).toThrow(/must stay disabled/);
    expect(() => assertRegistryConsistent([def("ethereum-sepolia"), { ...def("base-sepolia"), chainId: 11155111 }])).toThrow(/Duplicate chain id/);
    expect(() => assertRegistryConsistent([{ ...def("solana-devnet"), chainId: 5 }])).toThrow(/must not have one/);
  });

  it("uses the documented testnet chain ids", () => {
    expect(def("ethereum-sepolia").chainId).toBe(11155111);
    expect(def("optimism-sepolia").chainId).toBe(11155420);
    expect(def("bsc-testnet").chainId).toBe(97);
  });

  it("labels token standards per network", () => {
    expect(def("bsc-testnet").tokenStandards).toEqual(["BEP-20"]);
    expect(def("optimism-sepolia").tokenStandards).toEqual(["ERC-20"]);
    expect(def("solana-devnet").tokenStandards).toEqual(["SPL"]);
  });

  it("maps network ids to the env var the RPC parser reads", () => {
    for (const n of NETWORK_REGISTRY) {
      const parsed = parseRpcUrls({ [rpcEnvVar(n.id)]: "https://rpc.example" });
      expect(Object.keys(parsed), n.id).toEqual([n.id]);
    }
  });

  it("derives the support level from evidence, never from the status alone", () => {
    const base = def("ethereum-sepolia");
    const withV = (v: NetworkDefinition["verification"]) => ({ ...base, verification: v });
    expect(supportLevel({ integrationStatus: "PLANNED" }, base)).toBe("planned");
    expect(supportLevel({ integrationStatus: "IMPLEMENTED" }, withV({ liveRead: null, liveTransaction: null }))).toBe("mock_tested");
    expect(supportLevel({ integrationStatus: "IMPLEMENTED" }, withV({ liveRead: "2026-12-02", liveTransaction: null }))).toBe("live_read_verified");
    expect(supportLevel({ integrationStatus: "IMPLEMENTED" }, withV({ liveRead: "2026-12-02", liveTransaction: "2026-12-03" }))).toBe("live_transaction_verified");
    expect(supportLevel({ integrationStatus: "IMPLEMENTED" }, null)).toBe("mock_tested");
  });

  it("claims no live transaction for any network yet", () => {
    expect(NETWORK_REGISTRY.filter((n) => n.verification.liveTransaction)).toEqual([]);
  });

  it("keeps verified tokens unique per network and in canonical address form", () => {
    expect(() => assertTokensConsistent()).not.toThrow();
    const usdc = TOKENS.find((t) => t.networkId === "ethereum-sepolia" && t.symbol === "USDC")!;
    expect(() => assertTokensConsistent([usdc, { ...usdc, contractAddress: "0x0000000000000000000000000000000000000001" }])).toThrow(/Duplicate verified token/);
    expect(() => assertTokensConsistent([{ ...usdc, contractAddress: usdc.contractAddress.toUpperCase() }])).toThrow(/canonical/);
    expect(TOKENS.every((t) => t.verificationSource.length > 0)).toBe(true);
  });

  it("names token standards per network", () => {
    expect(tokenStandard("bsc-testnet", "ERC20")).toBe("BEP-20");
    expect(tokenStandard("avalanche-fuji", "ERC20")).toBe("ERC-20");
    expect(tokenStandard("tron-nile", "TRC20")).toBe("TRC-20");
    expect(tokenStandard("solana-devnet", "SPL")).toBe("SPL");
  });

  it("cleans on-chain token text", () => {
    expect(cleanTokenText("U\u202eSDT\u200b", 16)).toBe("USDT");
    expect(cleanTokenText("\u0000\u0007", 16)).toBeNull();
    expect(cleanTokenText("A".repeat(40), 16)).toHaveLength(16);
  });
});
