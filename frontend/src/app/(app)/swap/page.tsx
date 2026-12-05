import type { Metadata } from "next";
import { SwapView } from "@/components/app/swap/swap-view";
import { LiveSwap } from "@/components/app/swap/live-swap";
import { BACKEND_ENABLED } from "@/lib/api/client";

export const metadata: Metadata = { title: "Swap" };

export default function SwapPage() {
  return BACKEND_ENABLED ? <LiveSwap /> : <SwapView />;
}
