import type { Metadata } from "next";
import { PinScreen } from "@/components/auth/onboarding-screens";

export const metadata: Metadata = { title: "Create PIN" };

export default function Page() {
  return <PinScreen />;
}
