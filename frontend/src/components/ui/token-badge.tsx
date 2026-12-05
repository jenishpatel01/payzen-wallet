import Image from "next/image";
import { getAsset, getNetwork } from "@/lib/data/catalog";
import type { NetworkId } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * Official coin / network logos (from the open-source Trust Wallet assets
 * repository, saved in /public/logos). Each logo is cropped to a circle, the
 * way Trust Wallet shows them. If a logo is missing, a monogram is shown instead.
 */
export function CoinLogo({ src, alt, size, fallback, className, fluid = false }: { src?: string; alt: string; size: number; fallback: string; className?: string; /** Scale to the parent (className controls size) instead of a fixed pixel size */ fluid?: boolean }) {
  if (!src) {
    return (
      <span
        aria-label={alt}
        className={cn("inline-grid shrink-0 place-items-center rounded-full bg-obsidian font-mono font-semibold text-paper", className)}
        style={fluid ? { fontSize: size * 0.32 } : { width: size, height: size, fontSize: size * 0.32 }}
      >
        {fallback.slice(0, 3)}
      </span>
    );
  }
  return (
    <Image
      src={src}
      alt={alt}
      width={size * 2}
      height={size * 2}
      sizes={`${size}px`}
      className={cn("shrink-0 rounded-full object-cover", className)}
      style={fluid ? undefined : { width: size, height: size }}
    />
  );
}

export function TokenBadge({ symbol, size = 36, className, network }: { symbol: string; size?: number; className?: string; network?: NetworkId }) {
  const asset = getAsset(symbol);
  return (
    <span className={cn("relative inline-block shrink-0", className)} style={{ width: size, height: size }}>
      <CoinLogo src={asset.logo} alt={asset.name} size={size} fallback={symbol} className="shadow-[0_6px_14px_-8px_rgb(16_19_19/0.55)] ring-1 ring-ink/10" />
      {network && (
        <span className="absolute -bottom-0.5 -right-0.5">
          <NetworkDot id={network} size={Math.max(12, size * 0.38)} />
        </span>
      )}
    </span>
  );
}

export function NetworkDot({ id, size = 14, className }: { id: NetworkId; size?: number; className?: string }) {
  const net = getNetwork(id);
  return (
    <span title={net.name} className={cn("inline-grid place-items-center rounded-full bg-card ring-2 ring-card", className)} style={{ width: size, height: size }}>
      <CoinLogo src={net.logo} alt={net.name} size={Math.max(8, size - 2)} fallback={net.shortName} />
    </span>
  );
}

/** Network chip: logo + name. */
export function NetworkGlyph({ id, className, size = 28 }: { id: NetworkId; className?: string; size?: number }) {
  const net = getNetwork(id);
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <CoinLogo src={net.logo} alt="" size={size} fallback={net.shortName} className="ring-1 ring-ink/10" />
      <span>{net.name}</span>
    </span>
  );
}
