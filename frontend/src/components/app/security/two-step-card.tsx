"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Copy, KeyRound, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Field, Input, Pill } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { mfaApi } from "@/lib/api/auth";
import { errorMessage } from "@/lib/api/client";
import type { MfaStatus } from "@/lib/api/types";
import { toast } from "@/lib/store/toast";

type Step = { kind: "setup"; secret: string; otpauthUri: string } | { kind: "codes"; codes: string[] } | { kind: "confirm"; action: "disable" | "regenerate" } | null;

/**
 * Two-step verification with an authenticator app (TOTP) and single-use backup codes.
 * Every change asks for a recent sign-in (the reauthentication dialog handles that); turning it
 * off or replacing backup codes also needs a current code. The secret and the backup codes are
 * shown once and kept only in this component's state until it closes.
 */
export function TwoStepCard() {
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [step, setStep] = useState<Step>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    mfaApi.status().then(setStatus, () => setStatus(null));
  }, []);
  useEffect(load, [load]);

  const close = () => {
    setStep(null);
    setCode("");
    setError(null);
    setBusy(false);
    load();
  };

  const start = async () => {
    setBusy(true);
    try {
      const r = await mfaApi.setup();
      setStep({ kind: "setup", ...r });
    } catch (e) {
      toast.danger("Couldn't start setup", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!step || !code.trim()) return;
    setBusy(true);
    setError(null);
    try {
      if (step.kind === "setup") {
        const r = await mfaApi.enable(code.trim());
        setCode("");
        setStep({ kind: "codes", codes: r.backupCodes });
        toast.success("Two-step verification is on");
      } else if (step.kind === "confirm" && step.action === "disable") {
        await mfaApi.disable(code.trim());
        toast.success("Two-step verification is off");
        close();
      } else if (step.kind === "confirm") {
        const r = await mfaApi.regenerateBackupCodes(code.trim());
        setCode("");
        setStep({ kind: "codes", codes: r.backupCodes });
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const copy = (text: string, what: string) => {
    void navigator.clipboard?.writeText(text).then(() => toast.success(`${what} copied`));
  };

  return (
    <Card className="p-5">
      <CardHeader
        title="Two-step verification"
        subtitle={!status ? "Loading…" : !status.available ? "Not available on this server yet" : status.enabled ? `On · ${status.backupCodesRemaining} backup codes left` : "Off: signing in needs only your password and email"}
        action={status?.enabled ? <Pill tone="emerald">On</Pill> : undefined}
      />
      {status?.available && (
        <div className="mt-3 flex flex-wrap gap-2">
          {!status.enabled ? (
            <Button size="sm" leading={<ShieldCheck />} loading={busy && !step} onClick={() => void start()}>
              Set up authenticator app
            </Button>
          ) : (
            <>
              <Button size="sm" variant="soft" leading={<KeyRound />} onClick={() => setStep({ kind: "confirm", action: "regenerate" })}>
                New backup codes
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setStep({ kind: "confirm", action: "disable" })}>
                Turn off
              </Button>
            </>
          )}
        </div>
      )}

      <Sheet
        open={!!step}
        onClose={close}
        dismissible={step?.kind !== "codes"}
        title={step?.kind === "codes" ? "Save your backup codes" : step?.kind === "setup" ? "Set up your authenticator app" : step?.kind === "confirm" && step.action === "disable" ? "Turn off two-step verification" : "Replace backup codes"}
        size="sm"
      >
        {step?.kind === "codes" ? (
          <div className="space-y-4">
            <p className="text-[13.5px] text-ink-soft">Each code signs you in once if you lose your phone. Store them somewhere safe, like a password manager. They won&apos;t be shown again.</p>
            <ul className="grid grid-cols-2 gap-2 rounded-2xl bg-card p-4 font-mono text-[14px] shadow-sm">
              {step.codes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            <Button variant="secondary" block leading={<Copy />} onClick={() => copy(step.codes.join("\n"), "Backup codes")}>
              Copy codes
            </Button>
            <Button block onClick={close}>
              I&apos;ve saved them
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4" noValidate>
            {step?.kind === "setup" && (
              <>
                <p className="text-[13.5px] text-ink-soft">In your authenticator app, add an account and enter this setup key, then type the 6-digit code it shows.</p>
                <div className="rounded-2xl bg-card p-4 shadow-sm">
                  <p className="break-all font-mono text-[14px] tracking-wide text-ink">{step.secret.match(/.{1,4}/g)?.join(" ")}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {/* nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- copies the user's own setup key from the API, shown once during enrollment */}
                    <Button size="sm" variant="soft" leading={<Copy />} onClick={() => copy(step.secret, "Setup key")}>
                      Copy key
                    </Button>
                    {/* otpauth: is handled by an authenticator app on this device, if one is installed */}
                    <a href={step.otpauthUri} className="inline-flex items-center px-3 text-[13px] font-medium text-ink-soft underline-offset-2 hover:text-ink hover:underline">
                      Open in authenticator app
                    </a>
                  </div>
                </div>
              </>
            )}
            {step?.kind === "confirm" && (
              <p className="text-[13.5px] text-ink-soft">
                {step.action === "disable" ? "Signing in will need only your password and, on new devices, an emailed code." : "Your current backup codes will stop working."} Enter a code from your authenticator app or a backup code.
              </p>
            )}
            <Field label={step?.kind === "setup" ? "6-digit code" : "Authenticator or backup code"} htmlFor="mfa-code" error={error ?? undefined}>
              <Input id="mfa-code" value={code} onChange={(e) => setCode(e.target.value)} inputMode={step?.kind === "setup" ? "numeric" : "text"} autoComplete="one-time-code" disabled={busy} autoFocus />
            </Field>
            <Button type="submit" block loading={busy} disabled={!code.trim()} variant={step?.kind === "confirm" && step.action === "disable" ? "destructive" : undefined}>
              {step?.kind === "setup" ? "Turn on" : step?.kind === "confirm" && step.action === "disable" ? "Turn off" : "Replace codes"}
            </Button>
          </form>
        )}
      </Sheet>
    </Card>
  );
}
