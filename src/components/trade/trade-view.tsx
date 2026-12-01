"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { Card, Segmented } from "@/components/ui/primitives";
import { Reveal } from "@/components/motion/reveal";
import { BuyFlow } from "./buy-flow";
import { SellFlow } from "./sell-flow";
import { APPLE_PAY_REQUIREMENTS } from "@/lib/payments/apple-pay";
import { getOnRampProvider } from "@/lib/payments";
import { useOrders } from "@/lib/store/orders";
import Link from "next/link";

/** /buy: Buy and Sell in one place. `?mode=sell&asset=<coingecko id>` deep-links. */
export function TradeView() {
  const params = useSearchParams();
  const router = useRouter();
  const [mode, setModeState] = useState<"buy" | "sell">(params.get("mode") === "sell" ? "sell" : "buy");
  const asset = params.get("asset") ?? undefined;
  const provider = getOnRampProvider();
  const orders = useOrders((s) => s.orders);

  const setMode = (m: "buy" | "sell") => {
    setModeState(m);
    router.replace(m === "sell" ? "/buy?mode=sell" : "/buy", { scroll: false });
  };

  return (
    <div className="mx-auto grid max-w-5xl gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-4">
        <Reveal>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] font-medium tracking-display text-ink">{mode === "buy" ? "Buy crypto" : "Sell crypto"}</h1>
              <p className="text-[14px] text-ink-muted">Live prices in INR or USD. {provider.mode === "simulated" ? "Orders are simulated until a payment provider is connected." : `Powered by ${provider.name}.`}</p>
            </div>
            <Segmented label="Buy or sell" value={mode} onChange={setMode} options={[{ value: "buy", label: "Buy" }, { value: "sell", label: "Sell" }] as const} />
          </div>
        </Reveal>
        <Card tone="white" className="p-5 sm:p-7">
          {mode === "buy" ? <BuyFlow key={`buy-${asset ?? ""}`} initialAssetId={asset} /> : <SellFlow key={`sell-${asset ?? ""}`} initialAssetId={asset} />}
        </Card>
      </div>

      <aside className="space-y-4">
        <Card className="p-5">
          <h2 className="flex items-center gap-2 text-[15px] font-medium text-ink">
            <ShieldCheck className="size-4 text-emerald-deep" aria-hidden /> How buying works in PAYZEN
          </h2>
          <ul className="mt-3 space-y-2 text-[13px] text-ink-soft">
            <li>Prices are live from the market data provider; the provider adds a small spread and fee.</li>
            <li>Card and Apple Pay details go only to the payment provider. PAYZEN never sees them.</li>
            <li>Crypto is delivered to your own PAYZEN wallet on the network you choose.</li>
            <li>Providers verify your identity (KYC) before the first purchase, as the law requires.</li>
          </ul>
        </Card>
        <Card className="p-5">
          <h2 className="text-[15px] font-medium text-ink">Apple Pay needs</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-4 text-[12.5px] text-ink-muted">
            {APPLE_PAY_REQUIREMENTS.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <p className="mt-3 text-[12px] text-ink-muted">Availability depends on the provider and your country. Until those are in place, the Apple Pay option runs in simulated mode.</p>
        </Card>
        {orders.length > 0 && (
          <Card className="p-5">
            <h2 className="text-[15px] font-medium text-ink">This session</h2>
            <p className="mt-1 text-[13px] text-ink-muted">
              {orders.length} simulated order{orders.length > 1 ? "s" : ""}.{" "}
              <Link href="/activity?type=buy" className="font-medium text-ink-soft underline-offset-4 hover:text-ink hover:underline">
                See them in Activity
              </Link>
            </p>
          </Card>
        )}
      </aside>
    </div>
  );
}
