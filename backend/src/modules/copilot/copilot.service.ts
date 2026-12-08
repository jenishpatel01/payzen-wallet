import { Injectable } from "@nestjs/common";
import { decodeFunctionData, erc20Abi, parseAbi, type Hex } from "viem";
import { fromBaseUnits, MAX_UINT256 } from "../../common/amounts.js";
import { PrismaService } from "../../infra/prisma.service.js";
import type { BlockchainNetwork, SupportedAsset } from "../../generated/prisma/client.js";
import { RpcUnavailableError } from "../chains/chain.types.js";
import { ChainsService, toNetworkRef } from "../chains/chains.service.js";
import { displayAddress } from "../wallets/wallets.service.js";
import { PERMIT2_ADDRESS, permit2Abi, UNLIMITED_FLOOR } from "../chains/approvals-abi.js";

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


export type Basis = "verified" | "heuristic";
export interface RiskIndicator {
  code: string;
  severity: "info" | "low" | "medium" | "high";
  basis: Basis;
  message: string;
}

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
  requestedPermissions: { kind: string; token: string | null; spender: string; amount: string | null; unlimited: boolean }[];
  riskIndicators: RiskIndicator[];
  riskLevel: "low" | "medium" | "high";
  riskLevelBasis: "heuristic";
  warnings: string[];
  limitations: string[];
  analysisTimestamp: string;
}

@Injectable()
export class CopilotService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chains: ChainsService,
  ) {}

  async analyze(input: CopilotInput): Promise<CopilotAnalysis> {
    const net = toNetworkRef(input.network);
    const family = input.network.family;
    // Canonical form: EVM lower-case hex; Solana base58 is case-sensitive and kept as-is.
    const canon = (a: string) => (family === "EVM" ? a.toLowerCase() : a);
    const to = canon(input.to);
    const indicators: RiskIndicator[] = [];
    const limitations: string[] = [
      "No threat-intelligence provider is configured, so known-scam address lists were not checked.",
      "This analysis can miss risks. Only sign transactions you understand and expect.",
    ];
    if (input.network.isTestnet) limitations.push("Testnet: assets have no market value.");

    // ── Decode calldata (verified) ─────────────────────────────────────────
    let action: CopilotAnalysis["action"] = input.data && input.data !== "0x" ? "contract_call" : "native_transfer";
    let decodedCall: CopilotAnalysis["decodedCall"] = null;
    const permissions: CopilotAnalysis["requestedPermissions"] = [];
    let recipient = to;
    let amountBase = input.amountBase ?? (action === "native_transfer" ? input.value : null);
    // Solana/TRON token transfers arrive with the real recipient in `to` (no calldata to decode).
    if (family !== "EVM" && input.asset && input.asset.kind !== "NATIVE") action = "token_transfer";

    if (family === "EVM" && input.data && input.data !== "0x") {
      const decoded = tryDecode(input.data as Hex, to);
      if (decoded?.source === "permit2") {
        // Only calls to the canonical Permit2 address are read as Permit2 calls.
        decodedCall = { function: decoded.functionName, args: Object.fromEntries(decoded.args.map((v, i) => [decoded.names[i] ?? `arg${i}`, typeof v === "object" ? JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)) : String(v)])) };
        if (decoded.functionName === "approve") {
          const [token, spender, amountRaw, expiration] = decoded.args as [string, string, bigint, number];
          const amount = BigInt(String(amountRaw));
          action = "token_approval";
          permissions.push({ kind: "permit2_allowance", token: canon(token), spender: canon(spender), amount: amount.toString(), unlimited: amount >= UNLIMITED_FLOOR });
          recipient = canon(spender);
          if (amount === 0n) indicators.push({ code: "APPROVAL_REVOCATION", severity: "info", basis: "verified", message: "This sets a Permit2 allowance to zero." });
          else
            indicators.push({
              code: "PERMIT2_APPROVAL",
              severity: amount >= UNLIMITED_FLOOR ? "high" : "medium",
              basis: "verified",
              message: `Lets the spender move ${amount >= UNLIMITED_FLOOR ? "an unlimited amount" : "up to the amount shown"} of this token through Permit2 until ${new Date(Number(expiration) * 1000).toISOString()}.`,
            });
        } else if (decoded.functionName === "lockdown") {
          indicators.push({ code: "APPROVAL_REVOCATION", severity: "info", basis: "verified", message: "This removes Permit2 allowances (revokes spending permission)." });
        }
      } else if (decoded) {
        decodedCall = { function: decoded.functionName, args: Object.fromEntries(decoded.args.map((v, i) => [decoded.names[i] ?? `arg${i}`, String(v)])) };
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
            const unlimited = amount >= UNLIMITED_FLOOR;
            permissions.push({ kind: "erc20_allowance", token: to, spender: canon(String(a0)), amount: amount.toString(), unlimited });
            if (amount === 0n)
              indicators.push({ code: "APPROVAL_REVOCATION", severity: "info", basis: "verified", message: "This sets the allowance to zero (revokes spending permission)." });
            else if (unlimited)
              indicators.push({ code: "UNLIMITED_APPROVAL", severity: "high", basis: "verified", message: "Grants an unlimited allowance: the spender can move all of this token, now and later, until revoked." });
            else indicators.push({ code: "TOKEN_APPROVAL", severity: "medium", basis: "verified", message: "Grants another address permission to spend this token up to the amount shown." });
            recipient = canon(String(a0));
            break;
          }
          case "setApprovalForAll":
            action = "nft_operator_approval";
            permissions.push({ kind: "operator_all", token: to, spender: canon(String(a0)), amount: null, unlimited: a1 === true });
            if (a1 === true)
              indicators.push({ code: "OPERATOR_APPROVAL_ALL", severity: "high", basis: "verified", message: "Lets the operator move every NFT in this collection from your wallet." });
            else indicators.push({ code: "APPROVAL_REVOCATION", severity: "info", basis: "verified", message: "This removes the operator's permission over this collection." });
            recipient = canon(String(a0));
            break;
          case "permit":
            action = "permit_signature";
            permissions.push({ kind: "permit", token: to, spender: canon(String(a1)), amount: String(decoded.args[2]), unlimited: BigInt(String(decoded.args[2])) >= UNLIMITED_FLOOR });
            break;
          case "transferFrom":
            indicators.push({ code: "TRANSFER_FROM", severity: "medium", basis: "verified", message: "Moves tokens using an existing allowance." });
            break;
        }
      } else {
        indicators.push({ code: "UNDECODED_CALL", severity: "medium", basis: "heuristic", message: "PAYZEN can't decode this contract call. Make sure you trust the app that requested it." });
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

    if ((action === "native_transfer" || action === "token_transfer") && !contact && !own && !previous)
      indicators.push({ code: "NEW_RECIPIENT", severity: "low", basis: "verified", message: "You haven't sent to this address from PAYZEN before." });

    // Address poisoning: same visible prefix/suffix as a known address, different in the middle (heuristic).
    const known = contacts.map((c) => ({ address: c.address, name: c.name }));
    const pastTo = await this.prisma.transaction.findMany({ where: { userId: input.userId, status: "CONFIRMED", network: { family } }, select: { toAddress: true }, distinct: ["toAddress"], take: 200 });
    for (const t of pastTo) known.push({ address: t.toAddress, name: "an address you've paid before" });
    const look = known.find((k) => k.address !== recipient && lookalike(k.address, recipient, family === "EVM"));
    if (look)
      indicators.push({
        code: "ADDRESS_LOOKALIKE",
        severity: "high",
        basis: "heuristic",
        message: `This address starts and ends like ${look.name}'s but is different. This is a common scam (address poisoning). Check every character.`,
      });

    if (permissions.length && isContract === false)
      indicators.push({ code: "APPROVAL_TO_EOA", severity: "high", basis: "heuristic", message: "The spender is a regular wallet, not a contract. Legitimate apps almost always use contracts." });
    if (action === "token_transfer" && recipient === canon(input.asset?.contractAddress ?? to))
      indicators.push({ code: "SEND_TO_TOKEN_CONTRACT", severity: "high", basis: "verified", message: "You're sending tokens to the token's own contract. They will most likely be lost." });
    if (input.asset && amountBase !== null && input.balanceBase && input.balanceBase > 0n && amountBase * 100n > input.balanceBase * 80n)
      indicators.push({ code: "LARGE_SHARE_OF_BALANCE", severity: "low", basis: "verified", message: `This moves ${Number((amountBase * 100n) / input.balanceBase)}% of your ${input.asset.symbol} on ${input.network.name}.` });
    if (action === "native_transfer" && isContract)
      indicators.push({ code: "NATIVE_TO_CONTRACT", severity: "info", basis: "verified", message: "The destination is a contract. Make sure it's meant to receive funds directly." });

    const riskLevel = indicators.some((i) => i.severity === "high") ? "high" : indicators.some((i) => i.severity === "medium") ? "medium" : "low";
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
      requestedPermissions: permissions.map((p) => ({ ...p, amount: p.unlimited ? "unlimited" : p.amount, token: p.token ? displayAddress(family, p.token) : null, spender: displayAddress(family, p.spender) })),
      riskIndicators: indicators,
      riskLevel,
      riskLevelBasis: "heuristic",
      warnings: indicators.filter((i) => i.severity === "high").map((i) => i.message),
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
