"use client";

import { useEffect } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PayzenMark } from "@/components/brand/payzen-mark";

/** Unexpected runtime errors (not payment failures, which are handled in-flow). */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Hook for an error-reporting service once one exists.
    console.error(error);
  }, [error]);
  return (
    <div className="grid min-h-dvh place-items-center bg-canvas px-6 text-center">
      <div className="max-w-md">
        <PayzenMark className="mx-auto size-12" />
        <h1 className="mt-6 text-[32px] font-medium tracking-display text-ink">Something went wrong</h1>
        <p className="mt-2 text-[15px] text-ink-soft">This screen hit an unexpected error. Your wallet and funds aren&apos;t affected.</p>
        {error.digest && <p className="mt-2 font-mono text-[12px] text-ink-muted">Reference: {error.digest}</p>}
        <div className="mt-6 flex justify-center gap-2">
          <Button leading={<RotateCcw />} onClick={reset}>
            Try again
          </Button>
          <Button variant="secondary" href="/dashboard">
            Go to dashboard
          </Button>
        </div>
      </div>
    </div>
  );
}
