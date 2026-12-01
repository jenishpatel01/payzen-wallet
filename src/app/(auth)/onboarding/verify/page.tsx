import type { Metadata } from "next";
import { Suspense } from "react";
import { VerifyPhraseScreen } from "@/components/auth/onboarding-screens";

export const metadata: Metadata = { title: "Verify recovery phrase" };

export default function Page() {
  return (
    <Suspense>
      <VerifyPhraseScreen />
    </Suspense>
  );
}
