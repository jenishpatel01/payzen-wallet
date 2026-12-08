import { Inject, Injectable } from "@nestjs/common";
import { decodeFunctionData, erc20Abi, parseAbi, type Hex } from "viem";
import { fromBaseUnits, MAX_UINT256 } from "../../common/amounts.js";
import { PrismaService } from "../../infra/prisma.service.js";
import type { BlockchainNetwork, SupportedAsset } from "../../generated/prisma/client.js";
import { RpcUnavailableError } from "../chains/chain.types.js";
import { ChainsService, toNetworkRef } from "../chains/chains.service.js";
import { displayAddress } from "../wallets/wallets.service.js";
import { PERMIT2_ADDRESS, permit2Abi, UNLIMITED_FLOOR } from "../chains/approvals-abi.js";
import { evaluateRules, levelOf } from "./risk/rules.js";
import { lookupThreats, THREAT_INTEL_PROVIDER, type ThreatIntelProvider, type ThreatIntelStatus } from "./risk/threat-intel.js";
import type { PermissionFact, RiskFacts, RiskIndicator, RiskLevel } from "./risk/types.js";

/**
 * Transaction Copilot (backend foundation).
 *
 * Produces a structured explanation of a transaction BEFORE the user signs.
 * Every statement is tagged:
 *   - "verified":  derived from data we checked (decoded calldata, on-chain code, the user's own records)
 *   - "heuristic": a pattern that is often, but not always, a problem
 * It never says a transaction is safe and never signs or approves anything.
 */

const EXTRA_ABI = parseAbi([
  "function increaseAllowance(address spender, uint256 addedValue) returns (bool)",
  "function setApprovalForAll(address operator, bool approved)",
  "function permit(address owner, address spender, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s)",
]);


export type { Basis, RiskIndicator, RiskLevel } from "./risk/types.js";

export interface CopilotInput {
  userId: string;
  network: BlockchainNetwork;
  from: string;
  to: string;
  /** Native value in base units */
  value: bigint;
  data?: string | null;
  /** Asset being moved, when known (transfers) */
  asset?: SupportedAsset | null;
  amountBase?: bigint | null;
  /** Sender's balance of that asset, for share-of-balance checks */
  balanceBase?: bigint | null;
  feeBase?: bigint | null;
}

export interface CopilotAnalysis {
  transactionSummary: string;
  action: "native_transfer" | "token_transfer" | "token_approval" | "nft_operator_approval" | "permit_signature" | "contract_call";
  network: { id: string; name: string; isTestnet: boolean };
  destination: { address: string; isContract: boolean | null; label: string | null; knownContact: boolean; ownAccount: boolean; previouslyPaid: boolean };
  contractAddress: string | null;
  asset: { symbol: string; decimals: number } | null;
  amount: { base: string; formatted: string } | null;
  estimatedFee: { base: string; formatted: string; symbol: string } | null;
  decodedCall: { function: string; args: Record<string, string> } | null;
  requestedPermissions: { kind: string; token: string | null; spender: string; amount: string | null; unlimited: boolean; revokes: boolean }[];
  riskIndicators: RiskIndicator[];
  /** Highest indicator severity, capped at "high" for clients that predate "critical". */
  riskLevel: "low" | "medium" | "high";
  /** Full scale: low, medium, high, critical. */
  riskSeverity: RiskLevel;
  riskLevelBasis: "heuristic";
  /** Always false: the analysis informs, it never blocks a transaction. */
  blocking: false;
  threatIntel: ThreatIntelStatus;
  warnings: string[];
  limitations: string[];
  analysisTimestamp: string;
}

@Injectable()
export class CopilotService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chains: ChainsService,
    @Inject(THREAT_INTEL_PROVIDER) private readonly threatIntel: ThreatIntelProvider,
  ) {}

  async analyze(input: CopilotInput): Promise<CopilotAnalysis> {
    const net = toNetworkRef(input.network);
    const family = input.network.family;
    // Canonical form: EVM lower-case hex; Solana base58 is case-sensitive and kept as-is.
    const canon = (a: string) => (family === "EVM" ? a.toLowerCase() : a);
    const to = canon(input.to);
    const limitations: string[] = ["This analysis can miss risks. Only sign transactions you understand and expect."];
    if (input.network.isTestnet) limitations.push("Testnet: assets have no market value.");

    // ── Decode calldata (verified facts) ───────────────────────────────────
    let action: CopilotAnalysis["action"] = input.data && input.data !== "0x" ? "contract_call" : "native_transfer";
    let decodedCall: CopilotAnalysis["decodedCall"] = null;
    let decodedFunction: string | null = null;
    let undecodedCall = false;
    const permissions: PermissionFact[] = [];
    let recipient = to;
    let amountBase = input.amountBase ?? (action === "native_transfer" ? input.value : null);
    // Solana/TRON token transfers arrive with the real recipient in `to` (no calldata to decode).
    if (family !== "EVM" && input.asset && input.asset.kind !== "NATIVE") action = "token_transfer";

    if (family === "EVM" && input.data && input.data !== "0x") {
      const decoded = tryDecode(input.data as Hex, to);
      if (!decoded) undecodedCall = true;
      else {
        decodedFunction = decoded.functionName;
        decodedCall = { function: decoded.functionName, args: Object.fromEntries(decoded.args.map((v, i) => [decoded.names[i] ?? `arg${i}`, typeof v === "object" ? JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)) : String(v)])) };
      }
      if (decoded?.source === "permit2") {
        // Only calls to the canonical Permit2 address are read as Permit2 calls.
        if (decoded.functionName === "approve") {
          const [token, spender, amountRaw, expiration] = decoded.args as [string, string, bigint, number];
          const amount = BigInt(String(amountRaw));
          action = "token_approval";
          permissions.push({ kind: "permit2_allowance", token: canon(token), spender: canon(spender), amount: amount.toString(), unlimited: amount >= UNLIMITED_FLOOR, revokes: amount === 0n, expiration: Number(expiration) });
          recipient = canon(spender);
        } else if (decoded.functionName === "lockdown") {
          for (const pair of (decoded.args[0] ?? []) as { token: string; spender: string }[])
            permissions.push({ kind: "permit2_allowance", token: canon(pair.token), spender: canon(pair.spender), amount: "0", unlimited: false, revokes: true });
        }
      } else if (decoded) {
        const [a0, a1] = decoded.args as [unknown, unknown];
        switch (decoded.functionName) {
          case "transfer":
            action = "token_transfer";
            recipient = canon(String(a0));
            amountBase = BigInt(String(a1));
            break;
          case "approve":
          case "increaseAllowance": {
            action = "token_approval";
            const amount = BigInt(String(a1));
            permissions.push({ kind: "erc20_allowance", token: to, spender: canon(String(a0)), amount: amount.toString(), unlimited: amount >= UNLIMITED_FLOOR, revokes: decoded.functionName === "approve" && amount === 0n });
            recipient = canon(String(a0));
            break;
          }
          case "setApprovalForAll":
            action = "nft_operator_approval";
            permissions.push({ kind: "operator_all", token: to, spender: canon(String(a0)), amount: null, unlimited: a1 === true, revokes: a1 !== true });
            recipient = canon(String(a0));
            break;
          case "permit": {
            action = "permit_signature";
            const amount = BigInt(String(decoded.args[2]));
            permissions.push({ kind: "permit", token: to, spender: canon(String(a1)), amount: amount.toString(), unlimited: amount >= UNLIMITED_FLOOR, revokes: amount === 0n });
            break;
          }
        }
      }
    }

    // ── Facts about the destination (verified) ─────────────────────────────
    let isContract: boolean | null = null;
    const adapter = this.chains.adapter(family);
    if (adapter.isContract) {
      try {
        isContract = await adapter.isContract(net, recipient);
      } catch (err) {
        if (!(err instanceof RpcUnavailableError)) throw err;
        limitations.push("Couldn't check whether the destination is a contract (RPC unavailable).");
      }
    }
    const contacts = await this.prisma.paymentRecipient.findMany({ where: { userId: input.userId, family } });
    const own = await this.prisma.walletAccount.findFirst({ where: { family, address: recipient, wallet: { userId: input.userId, deletedAt: null } } });
    const previous = await this.prisma.transaction.findFirst({ where: { userId: input.userId, toAddress: recipient, status: "CONFIRMED" } });
    const contact = contacts.find((c) => c.address === recipient);

    // Address poisoning: same visible prefix/suffix as a known address, different in the middle.
    const known = contacts.map((c) => ({ address: c.address, name: c.name }));
    const pastTo = await this.prisma.transaction.findMany({ where: { userId: input.userId, status: "CONFIRMED", network: { family } }, select: { toAddress: true }, distinct: ["toAddress"], take: 200 });
    for (const t of pastTo) known.push({ address: t.toAddress, name: "an address you've paid before" });
    const look = known.find((k) => k.address !== recipient && lookalike(k.address, recipient, family === "EVM"));

    // ── Threat intelligence (only from a configured provider) ──────────────
    const threat = await lookupThreats(this.threatIntel, { networkId: input.network.id, family, addresses: [...new Set([to, recipient])] });
    if (threat.status.status === "not_configured") limitations.unshift("No threat-intelligence provider is configured, so known-scam address lists were not checked.");
    else if (threat.status.status === "unavailable") limitations.unshift(`The threat-intelligence provider (${threat.status.provider}) didn't answer, so known-scam lists were not checked this time.`);
    else limitations.unshift(`Checked against ${threat.status.provider}. Not being listed doesn't mean an address is safe.`);

    // ── Rules ───────────────────────────────────────────────────────────────
    const facts: RiskFacts = {
      family,
      network: { id: input.network.id, name: input.network.name, isTestnet: input.network.isTestnet },
      action,
      to,
      recipient,
      decodedFunction,
      undecodedCall,
      permissions,
      recipientIsContract: isContract,
      contactName: contact?.name ?? null,
      ownAccount: !!own,
      previouslyPaid: !!previous,
      lookalikeOf: look?.name ?? null,
      asset: input.asset ? { symbol: input.asset.symbol, contractAddress: input.asset.contractAddress ? canon(input.asset.contractAddress) : null } : null,
      amountBase,
      balanceBase: input.balanceBase ?? null,
      threats: threat.signals,
      threatProvider: threat.status.provider,
    };
    const { indicators, failedRules } = evaluateRules(facts);
    if (failedRules.length) limitations.push(`Some checks couldn't run (${failedRules.join(", ")}), so this review is incomplete.`);
    const riskSeverity = levelOf(indicators);
    const riskLevel = riskSeverity === "critical" ? "high" : riskSeverity;
    const asset = input.asset ?? null;
    const nativeAsset = await this.prisma.supportedAsset.findFirst({ where: { networkId: input.network.id, kind: "NATIVE" } });
    const amount = amountBase !== null && (asset || action === "native_transfer")
      ? { base: amountBase.toString(), formatted: fromBaseUnits(amountBase, asset?.decimals ?? input.network.nativeDecimals) }
      : null;
    const symbol = asset?.symbol ?? (action === "native_transfer" ? input.network.nativeSymbol : null);
    const dest = displayAddress(family, recipient);

    const summary =
      action === "native_transfer" || action === "token_transfer"
        ? `Send ${amount?.formatted ?? "?"} ${symbol ?? ""} to ${contact?.name ?? short(dest)} on ${input.network.name}. Confirmed transfers can't be reversed.`
        : action === "token_approval"
          ? `Allow ${short(dest)} to spend ${permissions[0]?.unlimited ? "an unlimited amount of" : "up to the shown amount of"} this token from your wallet.`
          : action === "nft_operator_approval"
            ? `Let ${short(dest)} move NFTs from this collection on your behalf.`
            : action === "permit_signature"
              ? "Sign a token permit that lets another address spend your tokens without a further transaction."
              : `Call a contract at ${short(dest)} on ${input.network.name}.`;

    return {
      transactionSummary: summary.replace(/\s+/g, " ").trim(),
      action,
      network: { id: input.network.id, name: input.network.name, isTestnet: input.network.isTestnet },
      destination: { address: dest, isContract, label: contact?.name ?? (own ? "Your own wallet" : null), knownContact: !!contact, ownAccount: !!own, previouslyPaid: !!previous },
      contractAddress: family === "EVM" && input.data && input.data !== "0x" ? displayAddress(family, to) : (asset?.contractAddress ?? null),
      asset: symbol ? { symbol, decimals: asset?.decimals ?? input.network.nativeDecimals } : null,
      amount,
      estimatedFee:
        input.feeBase != null && nativeAsset
          ? { base: input.feeBase.toString(), formatted: fromBaseUnits(input.feeBase, nativeAsset.decimals), symbol: nativeAsset.symbol }
          : null,
      decodedCall,
      requestedPermissions: permissions.map((p) => ({ kind: p.kind, amount: p.unlimited ? "unlimited" : p.amount, unlimited: p.unlimited, revokes: p.revokes, token: p.token ? displayAddress(family, p.token) : null, spender: displayAddress(family, p.spender) })),
      riskIndicators: indicators,
      riskLevel,
      riskSeverity,
      riskLevelBasis: "heuristic",
      blocking: false,
      threatIntel: threat.status,
      warnings: indicators.filter((i) => i.severity === "high" || i.severity === "critical").map((i) => i.message),
      limitations,
      analysisTimestamp: new Date().toISOString(),
    };
  }
}

function tryDecode(data: Hex, to: string) {
  const abis = [
    ...(to.toLowerCase() === PERMIT2_ADDRESS ? [{ source: "permit2" as const, abi: permit2Abi }] : []),
    { source: "erc20" as const, abi: erc20Abi },
    { source: "extra" as const, abi: EXTRA_ABI },
  ];
  for (const { source, abi } of abis) {
    try {
      const d = decodeFunctionData({ abi: abi as never, data }) as { functionName: string; args?: readonly unknown[] };
      const item = (abi as readonly { type: string; name?: string; inputs?: readonly { name?: string }[] }[]).find((x) => x.type === "function" && x.name === d.functionName);
      return { source, functionName: d.functionName, args: d.args ?? [], names: item?.inputs?.map((i) => i.name ?? "") ?? [] };
    } catch {
      /* try next ABI */
    }
  }
  return null;
}

/** Visible-characters lookalike: first 4 + last 4 significant characters equal, rest different. */
export function lookalike(a: string, b: string, evm: boolean) {
  const strip = (s: string) => (evm ? s.toLowerCase().replace(/^0x/, "") : s);
  const x = strip(a);
  const y = strip(b);
  if (x === y || x.length < 12 || y.length < 12) return false;
  return x.slice(0, 4) === y.slice(0, 4) && x.slice(-4) === y.slice(-4);
}

const short = (a: string) => (a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);

export { MAX_UINT256 };
