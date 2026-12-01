"use client";

import { RippleLink } from "@/components/ui/ripple-button";
import { NotFound } from "@/components/ui/not-found";

/** Client wrapper so next/link can be handed to the EasyUI NotFound component. */
export function NotFoundView() {
  return (
    <NotFound
      badgeLabel="Page not found"
      title="This page isn't in your wallet."
      description="The link may be broken or the page may have moved. Your funds and settings are unaffected."
      homeHref="/"
      homeLabel="Back to PAYZEN"
      backLabel="Go back"
      LinkComponent={RippleLink}
      includeDocumentMetadata={false}
      suggestions={[
        { label: "Dashboard", href: "/dashboard", description: "Balances, activity and quick actions" },
        { label: "Security Center", href: "/security", description: "Approvals, devices and alerts" },
        { label: "Support", href: "/support", description: "Help with your wallet" },
      ]}
      footer={<span>Error 404 · PAYZEN WALLET</span>}
    />
  );
}
