"use client";

import { useSyncExternalStore } from "react";
import { LoaderCircle } from "lucide-react";
import { detectApplePay, type ApplePayAvailability } from "@/lib/payments/apple-pay";
import type { ProviderMode } from "@/lib/payments/types";
import { cn } from "@/lib/utils";

const subscribe = () => () => {};
/** Device capability, read once on the client ("checking" during SSR so markup matches). */
export function useApplePayAvailability(): ApplePayAvailability {
  return useSyncExternalStore(subscribe, detectApplePay, () => "checking");
}

/**
 * Apple Pay confirm button.
 *
 * In simulated mode this never opens the Apple Pay sheet: there is no merchant
 * ID, no merchant validation endpoint and no processor, so starting a real
 * ApplePaySession would be misleading. It confirms the simulated order instead
 * and says so on the button.
 */
export function ApplePayButton({ onClick, mode, loading, disabled, className }: { onClick: () => void; mode: ProviderMode; loading?: boolean; disabled?: boolean; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || loading}
      aria-label={mode === "simulated" ? "Confirm with Apple Pay (simulated, nothing is charged)" : "Pay with Apple Pay"}
      className={cn(
        "relative flex h-13 w-full items-center justify-center gap-2 rounded-full bg-black text-[16px] font-medium tracking-snug text-white shadow-[0_14px_32px_-16px_rgb(0_0_0/0.8)] ring-1 ring-white/10 transition-[transform,opacity] hover:bg-[#111] active:scale-[0.99] disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald/70 focus-visible:ring-offset-2",
        className,
      )}
    >
      {loading ? <LoaderCircle className="size-5 animate-spin" aria-hidden /> : null}
      <span>Pay with Apple Pay</span>
      {mode === "simulated" && <span className="rounded-full bg-white/12 px-2 py-0.5 text-[11px] font-medium text-white/80">Simulated</span>}
    </button>
  );
}
