"use client";

import { useState } from "react";
import { GlassOTP, type GlassOTPStatus } from "@/components/ui/glass-otp";
import { Field, Input } from "@/components/ui/primitives";

/**
 * A 6-digit authenticator code in GlassOTP, with a switch to type a backup code instead
 * (XXXXX-XXXXX), for the places where either is accepted. The parent submits `value`.
 */
export function AuthenticatorCodeField({
  value,
  onChange,
  onComplete,
  status = "idle",
  error,
  disabled,
  allowBackup = true,
  id = "auth-code",
}: {
  value: string;
  onChange: (value: string) => void;
  /** Called when six digits are in (not for backup codes, which are submitted with the form). */
  onComplete?: (value: string) => void;
  status?: GlassOTPStatus;
  error?: string | null;
  disabled?: boolean;
  allowBackup?: boolean;
  id?: string;
}) {
  const [backup, setBackup] = useState(false);
  const toggle = () => {
    setBackup((b) => !b);
    onChange("");
  };
  return (
    <div>
      {backup ? (
        <Field label="Backup code" htmlFor={`${id}-backup`} error={error ?? undefined}>
          <Input id={`${id}-backup`} value={value} onChange={(e) => onChange(e.target.value)} placeholder="XXXXX-XXXXX" autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} disabled={disabled} autoFocus />
        </Field>
      ) : (
        <GlassOTP id={id} label="6-digit code from your authenticator app" value={value} onChange={onChange} onComplete={onComplete} status={error ? "error" : status} message={error} disabled={disabled} autoFocus />
      )}
      {allowBackup && (
        <button type="button" onClick={toggle} disabled={disabled} className="mt-1 text-[13px] font-medium text-ink-soft underline-offset-4 hover:text-ink hover:underline disabled:opacity-50">
          {backup ? "Use your authenticator app" : "Use a backup code instead"}
        </button>
      )}
    </div>
  );
}
