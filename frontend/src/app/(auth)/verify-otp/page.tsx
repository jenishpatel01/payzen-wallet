import type { Metadata } from "next";
import { Suspense } from "react";
import { OtpScreen } from "@/components/auth/auth-screens";

export const metadata: Metadata = { title: "Verification code" };

export default function Page() {
  return (
    <Suspense>
      <OtpScreen />
    </Suspense>
  );
}
