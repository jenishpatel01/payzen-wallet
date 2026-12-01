"use client";

import { RefreshCw, Star, TriangleExclamationPoint, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, Segmented, Skeleton } from "@/components/ui/primitives";
import { CoinLogo, NetworkDot } from "@/components/ui/token-badge";
import { getNetwork } from "@/lib/data/catalog";
import { homeLabel } from "@/lib/market/catalog";
import { freshness } from "@/lib/market/format";
import type { Cryptocurrency, TradeCurrency } from "@/lib/market/types";
import { usePrefs } from "@/lib/store/prefs";
import { cn } from "@/lib/utils";

/** 24h (or any) % change with direction; renders an em dash when the provider has no value. */
export function PriceChangeIndicator({ value, className, size = "sm" }: { value: number | null | undefined; className?: string; size?: "sm" | "md" }) {
  if (value == null) return <span className={cn("tabular text-ink-muted", className)}>—</span>;
  const up = value >= 0;
  return (
    <span
      className={cn(
        "tabular inline-flex items-center gap-0.5 font-medium",
        size === "md" ? "text-[14px]" : "text-[12.5px]",
        up ? "text-emerald-deep" : "text-danger",
        className,
      )}
      aria-label={`${up ? "Up" : "Down"} ${Math.abs(value).toFixed(2)} percent`}
    >
      <span aria-hidden className="text-[0.8em]">{up ? "▲" : "▼"}</span>
      {Math.abs(value).toFixed(2)}%
    </span>
  );
}

export function FavoriteButton({ id, name, className }: { id: string; name: string; className?: string }) {
  const on = usePrefs((s) => s.favoriteCoins.includes(id));
  const toggle = usePrefs((s) => s.toggleFavoriteCoin);
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={on ? `Remove ${name} from favourites` : `Add ${name} to favourites`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggle(id);
      }}
      className={cn("grid size-9 shrink-0 place-items-center rounded-full transition-colors hover:bg-ink/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald/60", className)}
    >
      <Star className={cn("size-[17px] transition-colors", on ? "fill-emerald text-emerald" : "text-ink-muted")} strokeWidth={1.8} />
    </button>
  );
}

export function CurrencyToggle({ className }: { className?: string }) {
  const c = usePrefs((s) => s.tradeCurrency);
  const set = usePrefs((s) => s.setTradeCurrency);
  return <Segmented label="Display currency" size="sm" value={c} onChange={set} options={[{ value: "INR", label: "₹ INR" }, { value: "USD", label: "$ USD" }] as const} className={className} />;
}

/** Coin logo from the live provider, monogram fallback while loading or if missing. */
export function MarketLogo({ src, symbol, name, size = 36, className }: { src: string | null | undefined; symbol: string; name: string; size?: number; className?: string }) {
  return <CoinLogo src={src ?? undefined} alt={name} size={size} fallback={symbol} className={cn("ring-1 ring-ink/10", className)} />;
}

/** Where an asset lives: network dot(s) + name, or its home chain when PAYZEN doesn't support it. */
export function NetworkLabel({ coin, max = 1, className }: { coin: Cryptocurrency; max?: number; className?: string }) {
  const label = homeLabel(coin, (n) => getNetwork(n).name);
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5 text-[12px] text-ink-muted", className)}>
      {coin.networks.slice(0, max).map((n) => (
        <NetworkDot key={n} id={n} size={13} />
      ))}
      <span className="truncate">
        {label}
        {coin.networks.length > max ? ` +${coin.networks.length - max}` : ""}
      </span>
    </span>
  );
}

/** "Live · CoinGecko · updated 1 min ago", or a stale warning. */
export function MarketSourceNote({ asOf, stale, className }: { asOf?: string; stale?: boolean; className?: string }) {
  return (
    <p className={cn("flex items-center gap-1.5 text-[12px] text-ink-muted", className)} suppressHydrationWarning>
      {stale ? (
        <>
          <TriangleExclamationPoint className="size-3.5 text-warning" aria-hidden />
          <span>Showing the last prices we received ({freshness(asOf)}). Live refresh failed; retrying.</span>
        </>
      ) : (
        <>
          <span className="size-1.5 rounded-full bg-emerald" aria-hidden />
          <span>Live market data from CoinGecko · updated {freshness(asOf)}</span>
        </>
      )}
    </p>
  );
}

export function MarketError({ message, onRetry, className }: { message?: string; onRetry: () => void; className?: string }) {
  return (
    <Card className={cn("flex flex-col items-center px-6 py-12 text-center", className)} role="alert">
      <span className="pz-tile grid size-14 place-items-center rounded-2xl">
        <WifiOff className="size-6 text-paper" strokeWidth={1.6} />
      </span>
      <p className="mt-4 text-[16px] font-medium tracking-snug text-ink">Market data is unavailable</p>
      <p className="mt-1 max-w-sm text-[14px] text-ink-muted">{message ?? "We couldn't reach the market data provider."} PAYZEN doesn&apos;t show made-up prices, so nothing is displayed until live data loads.</p>
      <Button className="mt-5" size="sm" variant="secondary" leading={<RefreshCw />} onClick={onRetry}>
        Try again
      </Button>
    </Card>
  );
}

export function CoinCardSkeleton() {
  return (
    <Card className="p-4" aria-hidden>
      <div className="flex items-center gap-3">
        <Skeleton className="size-10 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-3 w-14" />
        </div>
      </div>
      <Skeleton className="mt-5 h-6 w-32" />
      <Skeleton className="mt-3 h-10 w-full" />
      <div className="mt-4 flex gap-2">
        <Skeleton className="h-9 flex-1 rounded-full" />
        <Skeleton className="size-9 rounded-full" />
      </div>
    </Card>
  );
}

export function CoinRowSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div aria-hidden className="space-y-1">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-3 py-3">
          <Skeleton className="size-9 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-3 w-16" />
          </div>
          <Skeleton className="hidden h-7 w-20 sm:block" />
          <Skeleton className="h-4 w-20" />
        </div>
      ))}
    </div>
  );
}

/** Small label when an asset can't be bought in PAYZEN yet. */
export function MarketOnlyPill({ className }: { className?: string }) {
  return <span className={cn("inline-flex items-center rounded-full bg-ink/[0.06] px-2 py-0.5 text-[11px] font-medium text-ink-soft", className)}>Market data only</span>;
}

export function tradeCurrencyLabel(c: TradeCurrency) {
  return c === "INR" ? "Indian rupee" : "US dollar";
}
