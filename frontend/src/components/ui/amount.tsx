"use client";

import { AnimatePresence, motion } from "framer-motion";
import { usePrefs } from "@/lib/store/prefs";
import { useFx } from "@/lib/live/fx";
import { formatAmount, formatFiat } from "@/lib/format";
import { cn } from "@/lib/utils";

const MASK = "••••";

/**
 * Privacy-aware money. When Privacy Mode is on, the real value is not in the
 * DOM at all (only the mask), so it can't be read off a shared screen.
 */
export function Fiat({
  usd,
  className,
  compact,
  decimals,
  signed,
  reveal = false,
}: {
  usd: number;
  className?: string;
  compact?: boolean;
  decimals?: number;
  signed?: boolean;
  /** Ignore Privacy Mode (e.g. inside a confirmation the user is actively reviewing) */
  reveal?: boolean;
}) {
  const privacy = usePrefs((s) => s.privacyMode) && !reveal;
  const currency = usePrefs((s) => s.currency);
  // Re-render when the live rate for this currency arrives or changes.
  useFx((s) => s.rates[currency]?.rate);
  return (
    <Swap hidden={privacy} className={className}>
      {formatFiat(usd, currency, { compact, decimals, signed })}
    </Swap>
  );
}

export function TokenAmount({ amount, symbol, className, reveal = false, decimals }: { amount: number; symbol?: string; className?: string; reveal?: boolean; decimals?: number }) {
  const privacy = usePrefs((s) => s.privacyMode) && !reveal;
  return (
    <Swap hidden={privacy} className={className} mask={symbol ? `${MASK} ${symbol}` : MASK}>
      {formatAmount(amount, symbol, decimals)}
    </Swap>
  );
}

function Swap({ hidden, children, className, mask = MASK }: { hidden: boolean; children: string; className?: string; mask?: string }) {
  return (
    <span className={cn("relative inline-flex tabular", className)}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={hidden ? "mask" : "value"}
          initial={{ opacity: 0, filter: "blur(4px)" }}
          animate={{ opacity: 1, filter: "blur(0px)" }}
          exit={{ opacity: 0, filter: "blur(4px)" }}
          transition={{ duration: 0.18 }}
          aria-label={hidden ? "Hidden by Privacy Mode" : undefined}
        >
          {hidden ? mask : children}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
