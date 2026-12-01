import type { Metadata } from "next";
import { BiometricsScreen } from "@/components/auth/onboarding-screens";

export const metadata: Metadata = { title: "Biometric unlock" };

export default function Page() {
  return <BiometricsScreen />;
}
