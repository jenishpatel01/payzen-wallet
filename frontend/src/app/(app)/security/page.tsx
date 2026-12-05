import type { Metadata } from "next";
import { Suspense } from "react";
import { SecurityView } from "@/components/app/security/security-view";

export const metadata: Metadata = { title: "Security Center" };

export default function SecurityPage() {
  return (
    <Suspense>
      <SecurityView />
    </Suspense>
  );
}
