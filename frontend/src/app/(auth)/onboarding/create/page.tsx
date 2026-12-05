import type { Metadata } from "next";
import { CreateWalletScreen } from "@/components/auth/onboarding-screens";

export const metadata: Metadata = { title: "Create wallet" };

export default function Page() {
  return <CreateWalletScreen />;
}
