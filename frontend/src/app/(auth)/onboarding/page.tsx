import type { Metadata } from "next";
import { OnboardingChoice } from "@/components/auth/onboarding-screens";

export const metadata: Metadata = { title: "Set up your wallet" };

export default function Page() {
  return <OnboardingChoice />;
}
