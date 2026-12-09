import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { AppError } from "../../src/common/errors.js";
import { assertSwapContracts, isAllowedSwapContract, SWAP_CONTRACTS } from "../../src/modules/swaps/swap-allowlist.js";

/** The pinned swap contracts (P7-05): the backend refuses anything else, and so do both clients. */

const DIAMOND = "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE";
const OTHER = "0x000000000000000000000000000000000000dEaD";

const refusal = (fn: () => void) => {
  try {
    fn();
  } catch (err) {
    return err instanceof AppError ? err.code : String(err);
  }
  return null;
};

describe("swap contract allow-list", () => {
  it("allows the LI.FI Diamond on the supported mainnets, in any letter case", () => {
    for (const chainId of [1, 10, 56, 137, 8453, 42161, 43114]) {
      expect(isAllowedSwapContract(chainId, DIAMOND)).toBe(true);
      expect(isAllowedSwapContract(chainId, DIAMOND.toLowerCase())).toBe(true);
    }
  });

  it("refuses other contracts, unlisted chains, testnets and missing values", () => {
    expect(isAllowedSwapContract(1, OTHER)).toBe(false);
    expect(isAllowedSwapContract(324, DIAMOND)).toBe(false); // zkSync: a different Diamond address
    expect(isAllowedSwapContract(11155111, DIAMOND)).toBe(false); // Sepolia
    expect(isAllowedSwapContract(null, DIAMOND)).toBe(false);
    expect(isAllowedSwapContract(1, null)).toBe(false);
    expect(isAllowedSwapContract(1, "")).toBe(false);
  });

  it("checks both the router and the approval spender", () => {
    expect(refusal(() => assertSwapContracts(1, DIAMOND, null))).toBeNull();
    expect(refusal(() => assertSwapContracts(1, DIAMOND, DIAMOND))).toBeNull();
    expect(refusal(() => assertSwapContracts(1, OTHER, null))).toBe("SWAP_ROUTE_REFUSED");
    expect(refusal(() => assertSwapContracts(1, null, null))).toBe("SWAP_ROUTE_REFUSED");
    expect(refusal(() => assertSwapContracts(1, DIAMOND, OTHER))).toBe("SWAP_ROUTE_REFUSED");
  });

  it("matches the lists pinned in the mobile and web signers", () => {
    const expected = Object.entries(SWAP_CONTRACTS)
      .flatMap(([chainId, addresses]) => addresses.map((a) => `${chainId}:${a}`))
      .sort();
    for (const rel of ["../../../mobile/src/lib/wallet/chains/evm.ts", "../../../frontend/src/lib/wallet/intent.ts"]) {
      const src = readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
      const diamond = /const LIFI_DIAMOND = "(0x[0-9a-f]{40})";/.exec(src)?.[1];
      const block = /export const SWAP_CONTRACTS[^{]*\{([^}]*)\}/.exec(src)?.[1];
      expect(diamond, rel).toBeDefined();
      expect(block, rel).toBeDefined();
      const pinned = [...block!.matchAll(/(\d+): \[LIFI_DIAMOND\]/g)].map((m) => `${m[1]}:${diamond}`).sort();
      expect(pinned, rel).toEqual(expected);
    }
  });
});
