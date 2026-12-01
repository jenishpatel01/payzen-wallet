import type { Metadata } from "next";
import { Suspense } from "react";
import { SendFlow } from "@/components/app/send/send-flow";

export const metadata: Metadata = { title: "Send" };

export default function SendPage() {
  // SendFlow reads search params (?to=, ?scan=1), so it sits in a Suspense boundary.
  return (
    <Suspense>
      <SendFlow />
    </Suspense>
  );
}
