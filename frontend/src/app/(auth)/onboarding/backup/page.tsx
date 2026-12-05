import type { Metadata } from "next";
import { Suspense } from "react";
import { BackupScreen } from "@/components/auth/onboarding-screens";

export const metadata: Metadata = { title: "Back up recovery phrase" };

export default function Page() {
  return (
    <Suspense>
      <BackupScreen />
    </Suspense>
  );
}
