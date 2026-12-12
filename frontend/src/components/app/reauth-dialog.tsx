"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/primitives";
import { AuthenticatorCodeField } from "@/components/app/authenticator-code-field";
import { Sheet } from "@/components/ui/sheet";
import { authApi } from "@/lib/api/auth";
import { ApiError, errorMessage, setReauthHandler } from "@/lib/api/client";

/**
 * Answers the backend's REAUTHENTICATION_REQUIRED (sensitive actions such as trusting a device
 * or turning off two-step verification): asks for the account password, plus an authenticator
 * or backup code when two-step verification is on, then lets the API client retry the action
 * once. Cancelling fails the action with its original error. Nothing typed here is stored.
 */
export function ReauthDialog() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<((ok: boolean) => void) | null>(null);

  useEffect(() => {
    setReauthHandler(
      () =>
        new Promise<boolean>((resolve) => {
          // A second request while the dialog is open waits for the same answer.
          const prev = pending.current;
          pending.current = (ok) => {
            prev?.(ok);
            resolve(ok);
          };
          setOpen(true);
        }),
    );
    return () => setReauthHandler(null);
  }, []);

  const finish = (ok: boolean) => {
    pending.current?.(ok);
    pending.current = null;
    setOpen(false);
    setPassword("");
    setCode("");
    setNeedsCode(false);
    setError(null);
    setCodeError(null);
    setBusy(false);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password) return;
    setBusy(true);
    setError(null);
    setCodeError(null);
    try {
      await authApi.reauthenticate({ password, ...(needsCode && code.trim() ? { code: code.trim() } : {}) });
      finish(true);
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && err.code === "MFA_REQUIRED") return setNeedsCode(true);
      if (err instanceof ApiError && err.code === "INVALID_CODE") {
        setCode("");
        return setCodeError(errorMessage(err));
      }
      setError(errorMessage(err));
    }
  };

  return (
    <Sheet open={open} onClose={() => finish(false)} title="Confirm it's you" description="This change protects your account, so PAYZEN asks for your password again." size="sm">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Account password" htmlFor="reauth-password" error={error ?? undefined}>
          <Input id="reauth-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" disabled={busy} autoFocus />
        </Field>
        {needsCode && (
          <div>
            <p className="mb-2 text-[13.5px] text-ink-soft">Enter the code from your authenticator app, or a backup code.</p>
            <AuthenticatorCodeField id="reauth-code" value={code} onChange={setCode} error={codeError} disabled={busy} />
          </div>
        )}
        <Button type="submit" block loading={busy} disabled={!password || (needsCode && !code.trim())} leading={<ShieldCheck />}>
          Confirm
        </Button>
        <p className="text-center text-[12px] text-ink-muted">This is your PAYZEN account password, not your wallet password.</p>
      </form>
    </Sheet>
  );
}
