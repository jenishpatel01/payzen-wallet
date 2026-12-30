"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Download, Plus, RefreshCw, ShieldCheck, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, Skeleton } from "@/components/ui/primitives";
import { ReauthDialog } from "@/components/app/reauth-dialog";
import { BACKEND_ENABLED, SESSION_EXPIRED_EVENT } from "@/lib/api/client";
import { startSettingsSync, useLive } from "@/lib/live/session";
import { useFx } from "@/lib/live/fx";
import { toast } from "@/lib/store/toast";

/** Routes that work without a wallet (account-level screens). */
const NO_WALLET_OK = ["/settings", "/security", "/notifications", "/markets", "/support", "/assistant", "/my-portfolio"];
const REFRESH_MS = 60_000;

/**
 * Live-mode guard around every app screen:
 * - checks the session; signed-out users go to sign-in (with ?next=)
 * - an expired session anywhere sends the user to sign-in once, with a notice
 * - first load shows a skeleton; offline shows a retry, never stale demo data
 * - users without a wallet get a clear create / import choice
 * - light background refresh while the tab is visible
 * Demo mode renders children untouched.
 */
export function LiveGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const status = useLive((s) => s.status);
  const walletCount = useLive((s) => s.walletDtos.length);
  const offline = useLive((s) => s.status === "checking" && !!s.errors.profile);
  const bootstrap = useLive((s) => s.bootstrap);

  useEffect(() => {
    if (!BACKEND_ENABLED || status === "ready") return;
    void bootstrap().then((st) => {
      if (st === "signed-out") router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    });
    // Run on first mount and whenever the user lands back here signed out.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status === "ready"]);

  useEffect(() => {
    if (!BACKEND_ENABLED) return;
    const onExpired = () => {
      if (useLive.getState().status === "signed-out") return;
      useLive.getState().markSignedOut();
      toast.warning("Session ended", "Please sign in again.");
      router.replace(`/login?expired=1&next=${encodeURIComponent(window.location.pathname)}`);
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, [router]);

  useEffect(() => {
    if (!BACKEND_ENABLED || status !== "ready") return;
    void useFx.getState().load();
    return startSettingsSync();
  }, [status]);

  useEffect(() => {
    if (!BACKEND_ENABLED || status !== "ready") return;
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      void useLive.getState().sync(["transactions", "notifications", "wallets", "portfolio"]);
      void useFx.getState().load();
    };
    const id = window.setInterval(tick, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [status]);

  if (!BACKEND_ENABLED) return <>{children}</>;

  if (offline)
    return (
      <Card className="mx-auto mt-10 max-w-md p-8 text-center" role="alert">
        <WifiOff className="mx-auto size-8 text-ink-muted" />
        <p className="mt-3 text-[16px] font-medium text-ink">Can&apos;t reach PAYZEN</p>
        <p className="mt-1 text-[13.5px] text-ink-muted">Check your connection. Nothing is shown until real data loads.</p>
        <Button className="mt-5" variant="secondary" leading={<RefreshCw />} onClick={() => void bootstrap()}>
          Try again
        </Button>
      </Card>
    );

  if (status !== "ready")
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading your wallet">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-48 w-full rounded-[var(--radius-card)]" />
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-40 rounded-[var(--radius-card)]" />
          <Skeleton className="h-40 rounded-[var(--radius-card)]" />
        </div>
      </div>
    );

  if (walletCount === 0 && !NO_WALLET_OK.some((p) => pathname.startsWith(p)))
    return (
      <Card tone="white" className="mx-auto mt-6 max-w-xl p-7 sm:p-9">
        <span className="pz-tile grid size-12 place-items-center rounded-2xl">
          <ShieldCheck className="size-6 text-mint" />
        </span>
        <h1 className="mt-4 text-[24px] font-medium tracking-heading text-ink">Set up your wallet</h1>
        <p className="mt-1.5 text-[14px] text-ink-muted">
          Your PAYZEN account is ready. Create a wallet or import one you already have. Keys are made and kept in this browser, encrypted with a wallet password. PAYZEN only ever sees your public address.
        </p>
        <div className="mt-6 grid gap-2 sm:grid-cols-2">
          <Button href="/onboarding/create" leading={<Plus />}>
            Create a wallet
          </Button>
          <Button href="/onboarding/import" variant="secondary" leading={<Download />}>
            Import a wallet
          </Button>
        </div>
        <p className="mt-4 text-[12px] text-ink-muted">Testnets only. Mainnet is switched off until PAYZEN has passed an independent security audit.</p>
      </Card>
    );

  return (
    <>
      {children}
      <ReauthDialog />
    </>
  );
}
