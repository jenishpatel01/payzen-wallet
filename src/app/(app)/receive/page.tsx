import type { Metadata } from "next";
import { Suspense } from "react";
import { ReceiveView } from "@/components/app/receive-view";
import { LiveReceive } from "@/components/app/live-receive";
import { BACKEND_ENABLED } from "@/lib/api/client";

export const metadata: Metadata = { title: "Receive" };

export default function ReceivePage() {
  return <Suspense>{BACKEND_ENABLED ? <LiveReceive /> : <ReceiveView />}</Suspense>;
}
