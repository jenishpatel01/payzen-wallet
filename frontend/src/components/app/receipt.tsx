"use client";

import { useState } from "react";
import { Check, Copy, Download, History, RotateCcw, Share2 } from "lucide-react";
import { PaymentReceiptPrinter } from "@/components/ui/payment-receipt-printer";
import { PackageBox } from "@/components/ui/package-box";
import { PayzenMark } from "@/components/brand/payzen-mark";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/primitives";
import { usePrefs } from "@/lib/store/prefs";
import { useWallet } from "@/lib/store/wallet";
import { getNetwork } from "@/lib/data/catalog";
import { displayRate, formatAmount, formatDate, formatFiat, shortAddress } from "@/lib/format";
import { copyToClipboard } from "@/lib/utils";
import type { Transaction } from "@/lib/types";
import { toast } from "@/lib/store/toast";

const CURRENCY_SYMBOL: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", INR: "₹", AED: "AED ", SGD: "S$" };

export function receiptRef(tx: Transaction) {
  return `PZ-${tx.hash.slice(2, 8).toUpperCase()}`;
}

export function receiptText(tx: Transaction) {
  const net = getNetwork(tx.network);
  return [
    "PAYZEN WALLET · Receipt",
    `Reference: ${receiptRef(tx)}`,
    `Status: ${tx.status}`,
    `Amount: ${formatAmount(tx.amount, tx.symbol)} (${formatFiat(tx.usdValue)})`,
    tx.direction === "swap" ? `Received: ${formatAmount(tx.toAmount ?? 0, tx.toSymbol)}` : `Recipient: ${tx.counterpartyLabel ?? ""} ${tx.counterparty}`,
    `Network: ${net.name}`,
    `Network fee: ${formatFiat(tx.feeUsd, "USD", { decimals: 4 })}`,
    `Timestamp: ${formatDate(tx.timestamp, true)}`,
    `Transaction hash: ${tx.hash}`,
    "Demo build: simulated transaction, not on-chain.",
  ].join("\n");
}

/**
 * Receipt experience. Only renders once the application state says the
 * transaction is confirmed. A pending or failed transaction never gets a
 * "successful" receipt.
 */
export function TransactionReceipt({ tx, onViewTransaction }: { tx: Transaction; onViewTransaction?: () => void }) {
  const currency = usePrefs((s) => s.currency);
  const wallets = useWallet((s) => s.wallets);
  const [mode, setMode] = useState<"printed" | "package">("printed");
  const [replay, setReplay] = useState(0);
  const [copied, setCopied] = useState(false);

  if (tx.status !== "confirmed") {
    return <p className="rounded-2xl bg-mist p-4 text-[14px] text-ink-soft">A receipt is issued once the transaction is confirmed.</p>;
  }

  const net = getNetwork(tx.network);
  const { rate, currency: shownCurrency } = displayRate(currency);
  const fiat = (usd: number) => Number((usd * rate).toFixed(2));
  const wallet = wallets.find((w) => w.id === tx.walletId);
  const who = tx.direction === "swap" ? `${tx.symbol} → ${tx.toSymbol}` : (tx.counterpartyLabel ?? shortAddress(tx.counterparty));
  const ref = receiptRef(tx);
  const text = receiptText(tx);

  const share = async () => {
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    if (nav.share) {
      try {
        await nav.share({ title: `PAYZEN receipt ${ref}`, text });
        return;
      } catch {
        /* user cancelled: fall through to download */
      }
    }
    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `payzen-receipt-${ref}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Receipt downloaded", `${ref}.txt`);
  };

  return (
    <div>
      <div className="flex justify-center">
        <Segmented
          label="Receipt style"
          size="sm"
          value={mode}
          onChange={setMode}
          options={[
            { value: "printed", label: "Printed receipt" },
            { value: "package", label: "3D package" },
          ]}
        />
      </div>

      <div className="mt-4">
        {mode === "printed" ? (
          <PaymentReceiptPrinter
            key={`p-${replay}`}
            merchant="PAYZEN WALLET"
            merchantSubtext={`${net.name} · ${tx.direction === "in" ? "Incoming" : tx.direction === "swap" ? "Swap" : "Payment"}`}
            merchantLogo={<PayzenMark theme="dark" className="size-3.5" />}
            orderNumber={ref}
            date={new Date(tx.timestamp)}
            items={[
              {
                name: tx.direction === "swap" ? `Swap ${formatAmount(tx.amount, tx.symbol)}` : `${tx.direction === "in" ? "From" : "To"} ${who}`,
                description: tx.direction === "swap" ? `Received ${formatAmount(tx.toAmount ?? 0, tx.toSymbol)}` : formatAmount(tx.amount, tx.symbol),
                price: fiat(tx.usdValue),
                tag: tx.symbol,
              },
              { name: "Network fee", description: `${net.name} validators`, price: fiat(tx.feeUsd) },
            ]}
            total={fiat(tx.usdValue + tx.feeUsd)}
            currency={CURRENCY_SYMBOL[shownCurrency] ?? `${shownCurrency} `}
            paymentMethod={`${wallet?.name ?? "Wallet"} · ${tx.symbol} on ${net.shortName}`}
            message="Simulated transaction · demo build"
            statusTitle={tx.direction === "in" ? "Payment received" : "Payment confirmed"}
            statusSubtitle={`Confirmed on ${net.name}`}
            paperTheme="light"
            showActions={false}
          />
        ) : (
          <PackageBox
            key={`b-${replay}`}
            maxWidth={380}
            colors={{ box: "#1B2220", tape: "#00C987", paper: "#F5F7F6", ink: "#101313", accent: "#00A06C" }}
            label={
              <div className="flex h-full w-full flex-col items-center justify-center gap-1 rounded-[2px] bg-paper p-1 text-obsidian" aria-hidden>
                <PayzenMark className="size-1/2" />
                <span className="text-[7px] font-bold tracking-[0.2em]">PAYZEN</span>
              </div>
            }
            symbols={false}
            openLabel="Open your transaction package"
            closeLabel="Close package"
          >
            <div className="flex h-full flex-col px-6 pb-5 pt-6 text-obsidian">
              <div className="flex items-center justify-between text-[8.5px] font-medium uppercase tracking-[0.18em] text-ink-muted">
                <span className="flex items-center gap-1">
                  <PayzenMark className="size-3" /> PAYZEN receipt
                </span>
                <span className="font-mono tracking-normal">{ref}</span>
              </div>
              <h3 className="mt-4 text-[21px] font-medium leading-[1.08] tracking-heading">{tx.direction === "in" ? "Payment received." : "Payment confirmed."}</h3>
              <p className="mt-1 text-[10.5px] text-ink-muted">Settled on {net.name}.</p>
              <div className="my-3 border-t border-ink/10" />
              <div className="grid grid-cols-[1fr_auto] gap-x-4 text-[10px]">
                <div>
                  <p className="text-ink-muted">{tx.direction === "in" ? "From" : "Paid to"}</p>
                  <p className="mt-0.5 font-medium">{who}</p>
                  <p className="font-mono text-[9px] text-ink-muted">{shortAddress(tx.counterparty)}</p>
                </div>
                <div className="text-right">
                  <p className="text-ink-muted">Date</p>
                  <p className="mt-0.5 font-medium">{formatDate(tx.timestamp)}</p>
                </div>
              </div>
              <div className="my-3 border-t border-ink/10" />
              <ul className="space-y-1.5 text-[10.5px]">
                <li className="flex justify-between">
                  <span>{formatAmount(tx.amount, tx.symbol)}</span>
                  <span>{formatFiat(tx.usdValue, currency)}</span>
                </li>
                <li className="flex justify-between text-ink-muted">
                  <span>Network fee</span>
                  <span>{formatFiat(tx.feeUsd, currency, { decimals: tx.feeUsd < 0.1 ? 4 : 2 })}</span>
                </li>
              </ul>
              <div className="mt-3 flex items-baseline justify-between border-t border-ink/10 pt-2.5">
                <span className="text-[8.5px] font-medium uppercase tracking-[0.18em] text-ink-muted">Total</span>
                <span className="text-[18px] font-medium tracking-snug">{formatFiat(tx.usdValue + tx.feeUsd, currency)}</span>
              </div>
              <div className="mt-auto flex items-end justify-between">
                <span className="font-mono text-[8px] text-ink-muted">{shortAddress(tx.hash, 10, 6)}</span>
                <span className="grid size-[46px] -rotate-[10deg] place-items-center rounded-full border-[1.5px] border-emerald-deep text-[7.5px] font-semibold uppercase tracking-[0.16em] text-emerald-deep">
                  Settled
                </span>
              </div>
            </div>
          </PackageBox>
        )}
      </div>

      <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Button variant="soft" size="sm" leading={<RotateCcw />} onClick={() => setReplay((r) => r + 1)}>
          Replay
        </Button>
        <Button
          variant="soft"
          size="sm"
          leading={copied ? <Check /> : <Copy />}
          onClick={async () => {
            const ok = await copyToClipboard(text);
            setCopied(ok);
            if (ok) toast.success("Receipt details copied");
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "Copied" : "Copy details"}
        </Button>
        <Button variant="soft" size="sm" leading={typeof navigator !== "undefined" && "share" in navigator ? <Share2 /> : <Download />} onClick={share}>
          Share
        </Button>
        {onViewTransaction ? (
          <Button variant="soft" size="sm" leading={<History />} onClick={onViewTransaction}>
            Transaction
          </Button>
        ) : (
          <Button variant="soft" size="sm" leading={<History />} href={`/activity?tx=${tx.id}`}>
            Transaction
          </Button>
        )}
      </div>
    </div>
  );
}

export function ReceiptSheet({ tx, onClose }: { tx: Transaction | null; onClose: () => void }) {
  return (
    <Sheet open={!!tx} onClose={onClose} title="Receipt" description={tx ? receiptRef(tx) : undefined}>
      {tx && <TransactionReceipt tx={tx} />}
    </Sheet>
  );
}
