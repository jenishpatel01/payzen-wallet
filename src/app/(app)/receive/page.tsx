import type { Metadata } from "next";
import { Suspense } from "react";
import { ReceiveView } from "@/components/app/receive-view";

export const metadata: Metadata = { title: "Receive" };

export default function ReceivePage() {
  return (
    <Suspense>
      <ReceiveView />
    </Suspense>
  );
}
