import type { Metadata } from "next";
import { Suspense } from "react";
import { SendFlow } from "@/components/app/send/send-flow";
import { LiveSendFlow } from "@/components/app/send/live-send-flow";
import { BACKEND_ENABLED } from "@/lib/api/client";

export const metadata: Metadata = { title: "Send" };

export default function SendPage() {
  // Both flows read search params (?to=, ?amount=), so they sit in a Suspense boundary.
  // Backend mode: real prepare → sign on device → verify → broadcast. Demo mode: the simulator.
  return <Suspense>{BACKEND_ENABLED ? <LiveSendFlow /> : <SendFlow />}</Suspense>;
}
