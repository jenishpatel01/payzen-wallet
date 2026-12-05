import type { Metadata } from "next";
import { ImportWalletScreen } from "@/components/auth/onboarding-screens";

export const metadata: Metadata = { title: "Import wallet" };

export default function Page() {
  return <ImportWalletScreen />;
}
