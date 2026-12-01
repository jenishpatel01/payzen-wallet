import type { Metadata } from "next";
import { SecureWalletScreen } from "@/components/auth/onboarding-screens";

export const metadata: Metadata = { title: "Secure your wallet" };

export default function Page() {
  return <SecureWalletScreen />;
}
