import type { Metadata } from "next";
import { Suspense } from "react";
import { CopilotView } from "@/components/app/copilot/copilot-view";

export const metadata: Metadata = { title: "Transaction Copilot" };

export default function CopilotPage() {
  return (
    <Suspense>
      <CopilotView />
    </Suspense>
  );
}
