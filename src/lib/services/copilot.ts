import type { RiskLevel, TokenApproval, Transaction, TxAnalysis, Wallet } from "@/lib/types";
import { getAsset, getNetwork } from "@/lib/data/catalog";
import { formatAmount, formatFiat, shortAddress, timeAgo } from "@/lib/format";
import { portfolioSummary } from "@/lib/portfolio";

/**
 * Transaction Copilot engine: API boundary.
 *
 * In this frontend build the Copilot runs locally: it reads structured wallet
 * data and produces plain-language explanations with deterministic rules.
 * A production adapter can send the same structured context to a hosted model
 * and must return the same `TxAnalysis` / `CopilotReply` shapes. The UI says
 * clearly that this is the local engine.
 */

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const feeWords = (usd: number) =>
  usd < 0.05 ? "next to nothing" : usd < 1 ? "a few cents" : usd < 5 ? "a small amount" : "noticeably high right now";

export interface TransferContext {
  symbol: string;
  amount: number;
  network: Transaction["network"];
  recipient: string;
  recipientLabel?: string;
  knownContact: boolean;
  feeUsd: number;
  warning?: string;
  balance: number;
}

export function analyzeTransfer(ctx: TransferContext): TxAnalysis {
  const asset = getAsset(ctx.symbol);
  const net = getNetwork(ctx.network);
  const usd = ctx.amount * asset.priceUsd;
  const reasons: string[] = [];
  let risk: RiskLevel = "low";

  if (!ctx.knownContact) {
    reasons.push("You haven't sent to this recipient before.");
    risk = "medium";
  }
  if (ctx.warning?.includes("looks like")) {
    reasons.push("The address closely resembles a saved contact. This is a common scam called address poisoning.");
    risk = "high";
  }
  if (ctx.balance > 0 && ctx.amount / ctx.balance > 0.8) {
    reasons.push(`This sends ${Math.round((ctx.amount / ctx.balance) * 100)}% of your ${ctx.symbol} on ${net.name}.`);
    if (risk === "low") risk = "medium";
  }
  if (reasons.length === 0) reasons.push("Recipient is a saved contact and the amount is within your usual range.");

  const who = ctx.recipientLabel ?? shortAddress(ctx.recipient);
  return {
    title: `Send ${formatAmount(ctx.amount, ctx.symbol)} to ${who}`,
    summary: `This moves ${formatAmount(ctx.amount, ctx.symbol)} (about ${formatFiat(usd)}) from your wallet to ${who} on ${net.name}. Once it confirms it can't be reversed.`,
    action: "Simple transfer",
    asset: `${asset.name} (${ctx.symbol}) on ${net.name}`,
    counterparty: ctx.recipientLabel ? `${ctx.recipientLabel} · ${shortAddress(ctx.recipient)}` : shortAddress(ctx.recipient),
    counterpartyVerified: ctx.knownContact,
    permissions: ["No ongoing permissions. This is a one-time transfer."],
    feeUsd: ctx.feeUsd,
    feeExplanation: `The network fee of ${formatFiat(ctx.feeUsd, "USD", { decimals: ctx.feeUsd < 0.1 ? 4 : 2 })} is ${feeWords(ctx.feeUsd)}. It pays ${net.name} validators to process the transfer and goes to the network, not to PAYZEN.`,
    risk,
    riskReasons: reasons,
    recommendation:
      risk === "high"
        ? "Stop and compare the full address with the one your contact gave you, using a separate channel."
        : risk === "medium"
          ? "Consider sending a small test amount first."
          : "Looks routine. Review the amount and confirm when ready.",
  };
}

export function analyzeSwap(ctx: {
  from: string;
  to: string;
  amount: number;
  out: number;
  minOut: number;
  priceImpact: number;
  feeUsd: number;
  slippage: number;
  crossChain: boolean;
  fromNetwork: Transaction["network"];
  toNetwork: Transaction["network"];
  provider: string;
  bridge?: string;
}): TxAnalysis {
  const reasons: string[] = [];
  let risk: RiskLevel = "low";
  if (ctx.priceImpact > 2) {
    reasons.push(`Price impact is ${ctx.priceImpact.toFixed(2)}%. Your trade is large compared with available liquidity.`);
    risk = "medium";
  }
  if (ctx.slippage > 1) {
    reasons.push(`Slippage tolerance of ${ctx.slippage}% means you accept up to ${ctx.slippage}% less if the price moves.`);
    if (risk === "low") risk = "medium";
  }
  if (ctx.crossChain) reasons.push(`Funds pass through ${ctx.bridge ?? "a bridge"} while moving between networks. Arrival time can vary.`);
  if (reasons.length === 0) reasons.push("Liquidity is deep for this pair and slippage is conservative.");

  const fromNet = getNetwork(ctx.fromNetwork).name;
  const toNet = getNetwork(ctx.toNetwork).name;
  return {
    title: `Swap ${formatAmount(ctx.amount, ctx.from)} for ${ctx.to}`,
    summary: ctx.crossChain
      ? `You give ${formatAmount(ctx.amount, ctx.from)} on ${fromNet} and should receive about ${formatAmount(ctx.out, ctx.to)} on ${toNet}, via ${ctx.provider}.`
      : `You give ${formatAmount(ctx.amount, ctx.from)} and should receive about ${formatAmount(ctx.out, ctx.to)} on ${fromNet}, via ${ctx.provider}.`,
    action: ctx.crossChain ? "Cross-chain swap" : "Token swap",
    asset: `${ctx.from} → ${ctx.to}`,
    counterparty: ctx.provider,
    counterpartyVerified: true,
    permissions: [`A one-time spending approval for exactly ${formatAmount(ctx.amount, ctx.from)} (not unlimited).`],
    feeUsd: ctx.feeUsd,
    feeExplanation: `Total fees are about ${formatFiat(ctx.feeUsd)}, covering network gas${ctx.crossChain ? " and the bridge" : ""}. If the price moves beyond your slippage, the swap cancels and you only lose the gas spent.`,
    risk,
    riskReasons: reasons,
    recommendation: `You'll receive at least ${formatAmount(ctx.minOut, ctx.to)}. ${risk === "low" ? "Looks reasonable." : "Consider a smaller amount or lower slippage."}`,
  };
}

export function analyzeApproval(a: TokenApproval): TxAnalysis {
  const net = getNetwork(a.network);
  const unlimited = a.allowance === null;
  const reasons: string[] = [];
  if (unlimited) reasons.push("The allowance is unlimited, so this contract could move every unit of this token you ever hold.");
  if (!a.verified) reasons.push("The contract source isn't verified, so its behaviour can't be inspected.");
  if (!a.lastUsedAt) reasons.push("This approval has never been used since you granted it.");
  if (reasons.length === 0) reasons.push("Verified contract with a capped allowance that you use regularly.");
  return {
    title: `${a.spender} can spend your ${a.symbol}`,
    summary: `You allowed ${a.spender} to move ${unlimited ? "an unlimited amount" : formatAmount(a.allowance ?? 0, a.symbol)} of your ${a.symbol} on ${net.name} without asking again.`,
    action: "Token approval",
    asset: `${a.symbol} on ${net.name}`,
    counterparty: `${a.spender} · ${shortAddress(a.spenderAddress)}`,
    counterpartyVerified: a.verified,
    permissions: [unlimited ? "Spend any amount of this token" : `Spend up to ${formatAmount(a.allowance ?? 0, a.symbol)}`],
    feeUsd: 0,
    feeExplanation: "Revoking an approval is an on-chain transaction and costs a small network fee.",
    risk: a.risk,
    riskReasons: reasons,
    recommendation: a.risk === "low" ? "Fine to keep while you use this app." : "Revoke it, or reduce the limit to what you actually need.",
  };
}

export function explainTransaction(tx: Transaction): TxAnalysis {
  const asset = getAsset(tx.symbol);
  const net = getNetwork(tx.network);
  const who = tx.counterpartyLabel ?? (tx.counterparty.startsWith("0x") || tx.counterparty.length > 30 ? shortAddress(tx.counterparty) : tx.counterparty);
  const verbs: Record<Transaction["direction"], string> = {
    in: `You received ${formatAmount(tx.amount, tx.symbol)} from ${who}`,
    out: `You sent ${formatAmount(tx.amount, tx.symbol)} to ${who}`,
    swap: `You swapped ${formatAmount(tx.amount, tx.symbol)} for ${formatAmount(tx.toAmount ?? 0, tx.toSymbol)}`,
    approval: `You gave ${who} permission to spend your ${tx.symbol}`,
    contract: `You interacted with ${who}`,
  };
  const statusLine =
    tx.status === "pending" ? "It's still waiting for network confirmation." : tx.status === "failed" ? "It failed, so no funds moved apart from the network fee." : "It's confirmed and final.";
  return {
    title: verbs[tx.direction],
    summary: `${verbs[tx.direction]} on ${net.name}, ${timeAgo(tx.timestamp)}. ${statusLine}`,
    action: { in: "Incoming transfer", out: "Outgoing transfer", swap: "Swap", approval: "Token approval", contract: "Contract interaction" }[tx.direction],
    asset: `${asset.name} (${tx.symbol})`,
    counterparty: who,
    counterpartyVerified: !!tx.counterpartyLabel,
    permissions: tx.direction === "approval" ? ["Ongoing permission to spend this token. Review it in the Approval Firewall."] : ["None"],
    feeUsd: tx.feeUsd,
    feeExplanation: `The ${formatFiat(tx.feeUsd, "USD", { decimals: tx.feeUsd < 0.1 ? 4 : 2 })} fee went to ${net.name} validators.`,
    risk: tx.direction === "approval" ? "medium" : "low",
    riskReasons: tx.direction === "approval" ? ["Approvals stay active until you revoke them."] : ["Nothing unusual."],
    recommendation: tx.direction === "approval" ? "Check the allowance in Security → Approvals." : "No action needed.",
  };
}

export interface CopilotContext {
  wallets: Wallet[];
  transactions: Transaction[];
  approvals: TokenApproval[];
}

export interface CopilotReply {
  content: string;
  analysis?: TxAnalysis;
}

export const PROMPT_SUGGESTIONS = [
  "Explain my last transaction",
  "Why are Ethereum fees higher than Base?",
  "Which approvals should I revoke?",
  "How much did I spend this month?",
  "Summarise my wallet activity this week",
  "What does slippage mean?",
];

export async function respond(prompt: string, ctx: CopilotContext): Promise<CopilotReply> {
  await wait(700 + Math.min(900, prompt.length * 8));
  const q = prompt.toLowerCase();

  if (/(last|latest|recent).*(transaction|tx|transfer)|explain my last/.test(q)) {
    const tx = ctx.transactions[0];
    if (!tx) return { content: "You don't have any transactions yet." };
    const a = explainTransaction(tx);
    return { content: a.summary, analysis: a };
  }

  if (/approv|permission|allowance|revoke/.test(q)) {
    const risky = ctx.approvals.filter((a) => a.risk !== "low");
    if (risky.length === 0) return { content: "All your active approvals are low risk. Nothing needs revoking right now." };
    const lines = risky.map((a) => `• ${a.spender}: ${a.allowance === null ? "unlimited" : formatAmount(a.allowance, a.symbol)} ${a.symbol} on ${getNetwork(a.network).name}. ${a.reason ?? ""}`);
    return {
      content: `I'd review ${risky.length} approval${risky.length > 1 ? "s" : ""}:\n${lines.join("\n")}\n\nYou can revoke them in Security → Approval Firewall. Each revoke costs a small network fee.`,
      analysis: analyzeApproval(risky.sort((a, b) => (a.risk === "high" ? -1 : b.risk === "high" ? 1 : 0))[0]),
    };
  }

  if (/fee|gas/.test(q)) {
    return {
      content:
        "Fees pay validators to include your transaction in a block. Ethereum mainnet has the most demand for limited block space, so fees there are often a dollar or more. Layer 2 networks like Base and Arbitrum batch many transactions together and settle them on Ethereum, which brings the cost per transfer down to cents. PAYZEN shows the fee in your currency before you sign. If you're sending stablecoins, Base or Arbitrum is usually the cheapest route.",
    };
  }

  if (/spen|spent|month|budget/.test(q)) {
    const since = Date.now() - 30 * 86_400_000;
    const out = ctx.transactions.filter((t) => t.direction === "out" && t.status === "confirmed" && new Date(t.timestamp).getTime() > since);
    const total = out.reduce((s, t) => s + t.usdValue, 0);
    const byCat = new Map<string, number>();
    out.forEach((t) => byCat.set(t.category ?? "Other", (byCat.get(t.category ?? "Other") ?? 0) + t.usdValue));
    const top = [...byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    return {
      content: `Over the last 30 days you sent ${formatFiat(total)} across ${out.length} payments.${top.length ? `\n\nBiggest categories:\n${top.map(([c, v]) => `• ${c}: ${formatFiat(v)}`).join("\n")}` : ""}\n\nThis excludes swaps and moves between your own wallets.`,
    };
  }

  if (/summar|activity|week|overview/.test(q)) {
    const since = Date.now() - 7 * 86_400_000;
    const recent = ctx.transactions.filter((t) => new Date(t.timestamp).getTime() > since);
    const inflow = recent.filter((t) => t.direction === "in").reduce((s, t) => s + t.usdValue, 0);
    const outflow = recent.filter((t) => t.direction === "out" && t.status !== "failed").reduce((s, t) => s + t.usdValue, 0);
    const failed = recent.filter((t) => t.status === "failed").length;
    const pending = recent.filter((t) => t.status === "pending").length;
    const summary = portfolioSummary(ctx.wallets);
    return {
      content: `This week: ${recent.length} transactions. ${formatFiat(inflow)} came in and ${formatFiat(outflow)} went out.${pending ? ` ${pending} still pending.` : ""}${failed ? ` ${failed} failed (no funds lost, only fees).` : ""}\n\nYour portfolio is worth ${formatFiat(summary.total)}, ${summary.change24hPct >= 0 ? "up" : "down"} ${Math.abs(summary.change24hPct).toFixed(2)}% in 24h. ${summary.rows[0] ? `${summary.rows[0].name} is your largest position at ${((summary.rows[0].valueUsd / summary.total) * 100).toFixed(0)}%.` : ""}`,
    };
  }

  if (/slippage/.test(q)) {
    return {
      content:
        "Slippage is the difference between the price you see and the price you get, because prices can move while your swap waits to be processed. Your slippage tolerance is the most you'll accept. At 0.5%, a swap quoted at 100 USDC pays out at least 99.5 USDC, or it cancels. Lower tolerance protects you but may cause more cancellations in fast markets.",
    };
  }

  if (/bridge|cross.?chain/.test(q)) {
    return {
      content:
        "A cross-chain swap moves value between networks, for example USDC on Base to ETH on Arbitrum. PAYZEN compares routes by what you'll receive, total fees and expected time, and shows which bridge each route uses. Bridges add time and some smart-contract risk, so PAYZEN flags slower or less-tested routes before you confirm.",
    };
  }

  if (/safe|scam|risk|secure|poison/.test(q)) {
    const open = ctx.approvals.filter((a) => a.risk === "high").length;
    return {
      content: `A few habits keep a self-custody wallet safe:\n• Never share your recovery phrase. PAYZEN will never ask for it.\n• Check the full recipient address, not just the first and last characters (address poisoning).\n• Revoke approvals you no longer use${open ? `. You have ${open} high-risk approval${open > 1 ? "s" : ""} right now` : ""}.\n• Turn on Safe Mode for extra confirmations on large or first-time transfers.`,
    };
  }

  const hash = q.match(/0x[a-f0-9]{8,}/);
  if (hash) {
    const tx = ctx.transactions.find((t) => t.hash.toLowerCase().startsWith(hash[0]));
    if (tx) {
      const a = explainTransaction(tx);
      return { content: a.summary, analysis: a };
    }
  }

  return {
    content:
      "I can explain transactions, fees, approvals and your spending in plain language. Try asking “Explain my last transaction”, “Which approvals should I revoke?” or “How much did I spend this month?”.",
  };
}
