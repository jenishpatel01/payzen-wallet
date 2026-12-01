import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginScreen } from "@/components/auth/auth-screens";

export const metadata: Metadata = { title: "Sign in" };

export default function Page() {
  return (
    <Suspense>
      <LoginScreen />
    </Suspense>
  );
}
