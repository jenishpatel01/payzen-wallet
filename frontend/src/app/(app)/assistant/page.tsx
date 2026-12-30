import type { Metadata } from "next";
import { AssistantView } from "@/components/app/assistant/assistant-view";

export const metadata: Metadata = { title: "PAYZEN AI" };

export default function AssistantPage() {
  return <AssistantView />;
}
