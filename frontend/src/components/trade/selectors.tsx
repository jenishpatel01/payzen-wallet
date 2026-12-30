"use client";

import { useMemo, useState } from "react";
import { Banknote, Check, CreditCard, Landmark, Smartphone } from "lucide-react";
import { CoinSearch } from "@/components/markets/coin-search";
import { MarketLogo, NetworkLabel, PriceChangeIndicator } from "@/components/markets/market-ui";
import { CoinLogo } from "@/components/ui/token-badge";
import { EmptyState } from "@/components/ui/primitives";
import { useApplePayAvailability } from "./apple-pay-button";
import { getNetwork } from "@/lib/data/catalog";
import { formatPrice } from "@/lib/market/format";
import { searchRows, type MarketRow } from "@/lib/market/derive";
import type { TradeCurrency } from "@/lib/market/types";
import type { PaymentMethod, PaymentMethodKind, WithdrawalMethod } from "@/lib/payments/types";
import type { NetworkId } from "@/lib/types";
import { cn } from "@/lib/utils";

/* ─────────── Asset selector: WHAT you buy or sell ─────────── */

export function AssetSelector({ rows, currency, value, onSelect, extra, emptyText = "No assets match your search." }: { rows: MarketRow[]; currency: TradeCurrency; value?: string; onSelect: (id: string) => void; extra?: (r: MarketRow) => React.ReactNode; emptyText?: string }) {
  const [q, setQ] = useState("");
  const list = useMemo(() => searchRows(rows, q), [rows, q]);
  return (
    <div className="space-y-3">
      <CoinSearch value={q} onChange={setQ} placeholder="Search by name or ticker" />
      {list.length === 0 ? (
        <EmptyState title="Nothing found" body={emptyText} className="py-8" />
      ) : (
        <ul role="listbox" aria-label="Choose an asset" className="max-h-[22rem] space-y-1 overflow-y-auto pr-1">
          {list.map((r) => {
            const active = r.coin.id === value;
            return (
              <li key={r.coin.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => onSelect(r.coin.id)}
                  className={cn("flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-mist focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald/60", active && "bg-mist")}
                >
                  <MarketLogo src={r.market?.image} symbol={r.symbol} name={r.name} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14.5px] font-medium text-ink">
                      {r.name} <span className="font-mono text-[12px] font-normal text-ink-muted">{r.symbol}</span>
                    </span>
                    {extra ? extra(r) : <NetworkLabel coin={r.coin} max={2} />}
                  </span>
                  <span className="text-right">
                    <span className="tabular block text-[13.5px] text-ink">{formatPrice(r.market?.price ?? null, currency)}</span>
                    <PriceChangeIndicator value={r.market?.change24h} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* ─────────── Network selector: WHERE the asset is delivered ─────────── */

export function NetworkSelector({ networks, value, onChange, label = "Network", hint }: { networks: NetworkId[]; value: NetworkId; onChange: (n: NetworkId) => void; label?: string; hint?: string }) {
  return (
    <fieldset>
      <legend className="text-[13px] font-medium text-ink">{label}</legend>
      <p className="mt-0.5 text-[12.5px] text-ink-muted">{hint ?? "The blockchain the asset moves on. The same token on a different network is not interchangeable."}</p>
      <div role="radiogroup" aria-label={label} className="mt-2.5 flex flex-wrap gap-2">
        {networks.map((n) => {
          const net = getNetwork(n);
          const active = n === value;
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(n)}
              className={cn(
                "inline-flex h-10 items-center gap-2 rounded-full pl-1.5 pr-3.5 text-[13.5px] font-medium ring-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald/60",
                active ? "bg-ink text-canvas ring-ink" : "bg-card text-ink ring-ink/10 hover:ring-ink/25",
              )}
            >
              <CoinLogo src={net.logo} alt="" size={26} fallback={net.shortName} />
              {net.name}
              {active && <Check className="size-3.5 text-mint dark:text-[#007a52]" aria-hidden />}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/* ─────────── Payment / withdrawal method selector ─────────── */

const METHOD_ICON: Record<PaymentMethodKind, typeof CreditCard> = { apple_pay: Smartphone, upi: Smartphone, debit_card: CreditCard, credit_card: CreditCard, bank_transfer: Landmark };

function MethodRow({ id, label, detail, meta, icon: Icon, active, onSelect, disabled }: { id: string; label: string; detail: string; meta: string; icon: typeof CreditCard; active: boolean; onSelect: (id: string) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      disabled={disabled}
      onClick={() => onSelect(id)}
      className={cn(
        "flex w-full items-center gap-3 rounded-2xl p-3.5 text-left ring-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald/60 disabled:opacity-50",
        active ? "bg-card ring-2 ring-emerald/70" : "bg-card ring-ink/10 hover:ring-ink/25",
      )}
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-mist text-ink">
        <Icon className="size-[18px]" strokeWidth={1.8} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14.5px] font-medium text-ink">{label}</span>
        <span className="block truncate text-[12.5px] text-ink-muted">{detail}</span>
      </span>
      <span className="shrink-0 text-right text-[12px] text-ink-muted">{meta}</span>
      <span className={cn("grid size-5 shrink-0 place-items-center rounded-full ring-1", active ? "bg-emerald ring-emerald" : "ring-ink/20")} aria-hidden>
        {active && <Check className="size-3 text-obsidian" strokeWidth={3} />}
      </span>
    </button>
  );
}

/** Buy methods. Apple Pay gets its own premium card; card numbers are never collected here. */
export function PaymentMethodSelector({ methods, value, onChange, simulated }: { methods: PaymentMethod[]; value: string | null; onChange: (id: string) => void; simulated: boolean }) {
  const apple = methods.find((m) => m.kind === "apple_pay");
  const rest = methods.filter((m) => m.kind !== "apple_pay");
  const availability = useApplePayAvailability();
  return (
    <div role="radiogroup" aria-label="Payment method" className="space-y-2.5">
      {apple && (
        <button
          type="button"
          role="radio"
          aria-checked={value === apple.id}
          onClick={() => onChange(apple.id)}
          className={cn(
            "pz-tile relative w-full overflow-hidden rounded-[22px] p-4 text-left text-paper transition-[box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald/70",
            value === apple.id && "ring-2 ring-mint/80",
          )}
        >
          <span aria-hidden className="pointer-events-none absolute -right-10 -top-12 size-40 rounded-full bg-mint/10 blur-2xl" />
          <span className="relative flex items-start justify-between gap-3">
            <span>
              <span className="text-[11.5px] font-medium uppercase tracking-eyebrow text-silver">Fastest checkout</span>
              <span className="mt-1 block text-[20px] font-medium tracking-snug">Apple Pay</span>
              <span className="mt-0.5 block text-[12.5px] text-silver">{apple.detail} · {apple.feePct}% fee · {apple.settlement}</span>
            </span>
            <span className={cn("grid size-5 shrink-0 place-items-center rounded-full ring-1", value === apple.id ? "bg-mint ring-mint" : "ring-white/30")} aria-hidden>
              {value === apple.id && <Check className="size-3 text-obsidian" strokeWidth={3} />}
            </span>
          </span>
          <span className="relative mt-3 flex flex-wrap items-center gap-2 text-[11.5px]">
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-paper/85">
              {availability === "checking" ? "Checking this device…" : availability === "available" ? "This device supports Apple Pay" : "Not available in this browser (Safari on Apple devices only)"}
            </span>
            {simulated && <span className="rounded-full bg-warning/25 px-2 py-0.5 text-[#ffd98a]">Simulated: no processor connected</span>}
          </span>
        </button>
      )}
      {rest.map((m) => (
        <MethodRow key={m.id} id={m.id} label={m.label} detail={m.detail} meta={`${m.feePct}% · ${m.settlement}`} icon={METHOD_ICON[m.kind]} active={value === m.id} onSelect={onChange} disabled={!m.available} />
      ))}
      <p className="px-1 pt-1 text-[12px] text-ink-muted">Card and Apple Pay details are entered only in the payment provider&apos;s secure window. PAYZEN never sees or stores them.</p>
    </div>
  );
}

export function WithdrawalMethodSelector({ methods, value, onChange }: { methods: WithdrawalMethod[]; value: string | null; onChange: (id: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Withdrawal method" className="space-y-2.5">
      {methods.map((m) => (
        <MethodRow key={m.id} id={m.id} label={m.label} detail={m.detail} meta={`${m.feePct}% · ${m.settlement}`} icon={m.kind === "upi" ? Smartphone : Banknote} active={value === m.id} onSelect={onChange} />
      ))}
    </div>
  );
}
