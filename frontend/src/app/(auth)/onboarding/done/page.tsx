import type { Metadata } from "next";
import { DoneScreen } from "@/components/auth/onboarding-screens";

export const metadata: Metadata = { title: "Wallet ready" };

export default function Page() {
  return <DoneScreen />;
}
