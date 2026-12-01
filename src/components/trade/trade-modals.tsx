"use client";

import { Sheet } from "@/components/ui/sheet";
import { BuyFlow } from "./buy-flow";
import { SellFlow } from "./sell-flow";

/** Buy crypto in a sheet (bottom sheet on mobile, dialog on desktop). `assetId` preselects the asset. */
export function BuyCryptoModal({ open, onClose, assetId }: { open: boolean; onClose: () => void; assetId?: string }) {
  return (
    <Sheet open={open} onClose={onClose} title="Buy crypto" size="md">
      {/* Remount per asset so the flow starts fresh each time it opens */}
      {open && <BuyFlow key={assetId ?? "any"} initialAssetId={assetId} onDone={onClose} />}
    </Sheet>
  );
}

export function SellCryptoModal({ open, onClose, assetId }: { open: boolean; onClose: () => void; assetId?: string }) {
  return (
    <Sheet open={open} onClose={onClose} title="Sell crypto" size="md">
      {open && <SellFlow key={assetId ?? "any"} initialAssetId={assetId} onDone={onClose} />}
    </Sheet>
  );
}
