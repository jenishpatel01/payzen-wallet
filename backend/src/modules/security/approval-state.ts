import type { NetworkRef } from "../chains/chain.types.js";
import { UNLIMITED_FLOOR, type ApprovalKindName } from "../chains/approvals-abi.js";
import type { EvmAdapter } from "../chains/evm.adapter.js";

export interface ApprovalState {
  /** ERC-20 / Permit2: amount in base units. NFT operator: 1 = approved, 0 = not. */
  allowanceBase: string;
  isUnlimited: boolean;
  status: "ACTIVE" | "REVOKED" | "EXPIRED";
  expiresAt: Date | null;
  lastCheckedAt: Date;
  lastCheckedBlock: bigint;
}

/**
 * Reads an approval's current state from the chain. The chain is the only source of truth:
 * a row is REVOKED only when the chain reports zero / not approved.
 */
export async function readApprovalState(
  evm: EvmAdapter,
  network: NetworkRef,
  a: { kind: ApprovalKindName; tokenAddress: string; spenderAddress: string; owner: string },
  now = new Date(),
): Promise<ApprovalState> {
  switch (a.kind) {
    case "ERC20_ALLOWANCE": {
      const { value, atBlock } = await evm.readAllowance(network, a.tokenAddress, a.owner, a.spenderAddress);
      return { allowanceBase: value.toString(), isUnlimited: value >= UNLIMITED_FLOOR, status: value === BigInt(0) ? "REVOKED" : "ACTIVE", expiresAt: null, lastCheckedAt: now, lastCheckedBlock: atBlock };
    }
    case "NFT_OPERATOR": {
      const { approved, atBlock } = await evm.readOperatorApproval(network, a.tokenAddress, a.owner, a.spenderAddress);
      // An operator approval covers every item in the collection, now and later.
      return { allowanceBase: approved ? "1" : "0", isUnlimited: approved, status: approved ? "ACTIVE" : "REVOKED", expiresAt: null, lastCheckedAt: now, lastCheckedBlock: atBlock };
    }
    case "PERMIT2_ALLOWANCE": {
      const { amount, expiration, atBlock } = await evm.readPermit2Allowance(network, a.owner, a.tokenAddress, a.spenderAddress);
      const expiresAt = expiration > 0 ? new Date(expiration * 1000) : null;
      // Permit2 treats an allowance as spendable while block.timestamp <= expiration.
      const expired = expiresAt !== null && expiresAt.getTime() < now.getTime();
      const status = amount === BigInt(0) ? "REVOKED" : expired ? "EXPIRED" : "ACTIVE";
      return { allowanceBase: amount.toString(), isUnlimited: amount >= UNLIMITED_FLOOR && !expired, status, expiresAt, lastCheckedAt: now, lastCheckedBlock: atBlock };
    }
  }
}
