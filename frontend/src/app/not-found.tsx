import type { Metadata } from "next";
import Link from "next/link";
import { PayzenLockup } from "@/components/brand/payzen-mark";
import { NotFoundView } from "@/components/site/not-found-view";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

/**
 * Route-level 404 (EasyUI NotFound). Only for missing pages. Payment
 * failures have their own contextual screens in the send and swap flows.
 */
export default function NotFoundPage() {
  return (
    <div className="relative bg-canvas">
      <Link href="/" className="absolute left-6 top-6 z-10" aria-label="PAYZEN Wallet home">
        <PayzenLockup />
      </Link>
      <NotFoundView />
    </div>
  );
}
