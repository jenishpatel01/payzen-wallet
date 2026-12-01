"use client";
import { RippleButton } from "@/components/ui/ripple-button";

import { useState } from "react";
import { Check, Copy, ExternalLink, Receipt, Sparkles } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Pill, RiskBadge, StatusBadge } from "@/components/ui/primitives";
import { Fiat, TokenAmount } from "@/components/ui/amount";
import { TokenBadge } from "@/components/ui/token-badge";
import { ReceiptSheet } from "@/components/app/receipt";
import { explainTransaction } from "@/lib/services/copilot";
import { getNetwork } from "@/lib/data/catalog";
import { cn, copyToClipboard } from "@/lib/utils";
import { formatDate, shortAddress } from "@/lib/format";
import type { Transaction } from "@/lib/types";
import { txTitle } from "./tx-row";

export function TxDetailSheet({ tx, onClose }: { tx: Transaction | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const [receipt, setReceipt] = useState(false);
  if (!tx) return <Sheet open={false} onClose={onClose} title="">{null}</Sheet>;
  const net = getNetwork(tx.network);
  const analysis = explainTransaction(tx);

  const rows: [string, React.ReactNode][] = [
    ["Status", <StatusBadge key="s" status={tx.status} />],
    ["Network", net.name],
    [tx.direction === "in" ? "From" : "To", <span key="c" className="font-mono text-[13px]">{tx.counterpartyLabel ? `${tx.counterpartyLabel} · ` : ""}{shortAddress(tx.counterparty)}</span>],
    ["Network fee", tx.feeLabel !== undefined ? (tx.feeLabel ?? "Not known yet") : <Fiat key="f" usd={tx.feeUsd} decimals={tx.feeUsd < 0.1 ? 4 : 2} />],
    ["Date", <time key="d" suppressHydrationWarning>{formatDate(tx.timestamp, true)}</time>],
  ];
  if (tx.requiredConfirmations) rows.push(["Confirmations", `${Math.min(tx.confirmations ?? 0, tx.requiredConfirmations)} of ${tx.requiredConfirmations}`]);
  if (tx.failureReason) rows.push(["Failure", <span key="fr" className="text-danger">{tx.failureReason}</span>]);
  if (tx.note) rows.push(["Note", tx.note]);
  const live = tx.valueKnown === false;

  return (
    <>
      <Sheet
        open={!!tx && !receipt}
        onClose={onClose}
        title={txTitle(tx)}
        description={analysis.action}
        footer={
          <div className="flex flex-wrap gap-2">
            {live && tx.explorerUrl && (
              <Button href={tx.explorerUrl} variant="primary" leading={<ExternalLink />} className="flex-1">
                View on {net.explorerName}
              </Button>
            )}
            {!live && tx.status === "confirmed" && tx.direction !== "approval" && (
              <Button variant="primary" leading={<Receipt />} onClick={() => setReceipt(true)} className="flex-1">
                View receipt
              </Button>
            )}
            {!live && (
              <Button href={`/copilot?tx=${tx.id}`} variant="secondary" leading={<Sparkles />} className="flex-1">
                Ask Copilot
              </Button>
            )}
          </div>
        }
      >
        <div className="flex flex-col items-center rounded-[1.5rem] bg-mist px-4 py-6 text-center">
          <TokenBadge symbol={tx.direction === "swap" ? (tx.toSymbol ?? tx.symbol) : tx.symbol} size={52} network={tx.network} />
          <p className="mt-3 text-[30px] font-medium tracking-display text-ink">
            {tx.direction === "in" ? "+" : tx.direction === "out" ? "−" : ""}
            <TokenAmount amount={tx.direction === "swap" ? (tx.toAmount ?? 0) : tx.amount} symbol={tx.direction === "swap" ? tx.toSymbol : tx.symbol} className="font-sans" />
          </p>
          {tx.direction === "swap" && (
            <p className="text-[13px] text-ink-muted">
              for <TokenAmount amount={tx.amount} symbol={tx.symbol} />
            </p>
          )}
          {live ? <p className="mt-1 text-[13px] text-ink-muted">Testnet tokens: no market value</p> : <Fiat usd={tx.usdValue} className="mt-1 text-[14px] text-ink-muted" />}
        </div>

        <dl className="mt-4 divide-y divide-line rounded-[1.5rem] bg-card px-4 shadow-[var(--shadow-card)]">
          {rows.map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-4 py-3 text-[14px]">
              <dt className="text-ink-muted">{k}</dt>
              <dd className="text-right font-medium text-ink">{v}</dd>
            </div>
          ))}
          <div className="flex items-center justify-between gap-4 py-3 text-[14px]">
            <dt className="text-ink-muted">Transaction hash</dt>
            <dd className="flex items-center gap-1.5">
              <span className="font-mono text-[12.5px] text-ink">{shortAddress(tx.hash, 8, 6)}</span>
              <RippleButton
                type="button"
                aria-label="Copy transaction hash"
                onClick={async () => {
                  setCopied(await copyToClipboard(tx.hash));
                  setTimeout(() => setCopied(false), 1500);
                }}
                className="grid size-7 place-items-center rounded-full hover:bg-mist"
              >
                {copied ? <Check className="size-3.5 text-emerald-deep" /> : <Copy className="size-3.5 text-ink-muted" />}
              </RippleButton>
            </dd>
          </div>
        </dl>
        {!live && (
          <p className="mt-2 flex items-center gap-1 px-1 text-[12px] text-ink-muted">
            <ExternalLink className="size-3" /> {net.explorerName} links are disabled in this demo: sample hashes don&apos;t exist on-chain.
          </p>
        )}

        {/* The local Copilot rules engine explains demo data only; live transactions get Copilot analysis before signing. */}
        <section aria-label="Copilot explanation" className={cn("mt-4 rounded-[1.5rem] bg-obsidian p-4 text-paper", live && "hidden")}>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[13px] font-medium">
              <Sparkles className="size-4 text-mint" /> Copilot explains
            </span>
            <RiskBadge risk={analysis.risk} />
          </div>
          <p className="mt-2 text-[14px] leading-relaxed text-paper/90">{analysis.summary}</p>
          <p className="mt-2 text-[12.5px] text-silver">{analysis.feeExplanation}</p>
          {analysis.recommendation && (
            <Pill tone="neutral" className="mt-3 !bg-white/10 !text-paper/85">
              {analysis.recommendation}
            </Pill>
          )}
        </section>
      </Sheet>
      <ReceiptSheet tx={receipt ? tx : null} onClose={() => setReceipt(false)} />
    </>
  );
}
