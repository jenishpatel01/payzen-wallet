import type { Metadata } from "next";
import { Suspense } from "react";
import { TradeView } from "@/components/trade/trade-view";

export const metadata: Metadata = { title: "Buy and sell crypto" };

export default function BuyPage() {
  return (
    <Suspense>
      <TradeView />
    </Suspense>
  );
}
