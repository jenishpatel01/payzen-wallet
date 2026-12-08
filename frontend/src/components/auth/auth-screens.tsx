"use client";
import { RippleButton } from "@/components/ui/ripple-button";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { CheckCircle2, Eye, EyeOff, KeyRound, MailCheck, MailOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/primitives";
import { AuthHeading } from "./auth-shell";
import { cn } from "@/lib/utils";
import { BACKEND_ENABLED, ApiError, errorMessage } from "@/lib/api/client";
import { authApi } from "@/lib/api/auth";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function PasswordInput({ id, value, onChange, autoComplete, invalid }: { id: string; value: string; onChange: (v: string) => void; autoComplete: string; invalid?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input id={id} type={show ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} aria-invalid={invalid} className="pr-12" />
      <RippleButton type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} className="absolute right-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full text-ink-muted hover:bg-mist">
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </RippleButton>
    </div>
  );
}

function strength(pw: string) {
  let s = 0;
  if (pw.length >= 10) s++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw)) s++;
  return s;
}

/** Only same-site relative paths are allowed as a post-login destination (no open redirects). */
const safeNext = (v: string | null) => (v && v.startsWith("/") && !v.startsWith("//") ? v : "/dashboard");

export function LoginScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const expired = params.get("expired") === "1";
  const [email, setEmail] = useState(BACKEND_ENABLED ? "" : "aarav@payzen.demo");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [passkey, setPasskey] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!EMAIL.test(email)) return setError("Enter a valid email address.");
    if (password.length < 8) return setError("Your password has at least 8 characters.");
    setError(null);
    setLoading(true);
    if (BACKEND_ENABLED) {
      try {
        const r = await authApi.login({ email, password });
        if (r.status === "AUTHENTICATED") return router.push(next);
        if (r.status === "MFA_REQUIRED") return router.push(`/verify-otp?mode=mfa&next=${encodeURIComponent(next)}&challenge=${r.challengeId}`);
        return router.push(`/verify-otp?email=${encodeURIComponent(email)}&next=${encodeURIComponent(next)}&challenge=${r.challengeId}`);
      } catch (err) {
        setLoading(false);
        if (err instanceof ApiError && err.code === "EMAIL_NOT_VERIFIED")
          return router.push(`/verify-otp?email=${encodeURIComponent(email)}&next=/onboarding&mode=email`);
        return setError(errorMessage(err));
      }
    }
    await wait(800);
    router.push(`/verify-otp?email=${encodeURIComponent(email)}&next=/dashboard`);
  };

  return (
    <>
      <AuthHeading eyebrow="Welcome back" title="Sign in to PAYZEN" sub="Your financial world, one intelligent wallet." />
      {expired && (
        <p role="status" className="mb-4 rounded-2xl bg-warning/10 px-4 py-3 text-[13px] text-ink-soft ring-1 ring-warning/25">
          Your session ended, so you were signed out. Sign in again to continue.
        </p>
      )}
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Email" htmlFor="email">
          <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </Field>
        <Field label="Password" htmlFor="password" trailing={<Link href="/forgot-password" className="text-[13px] font-medium text-ink-soft hover:text-ink">Forgot password?</Link>} error={error ?? undefined}>
          <PasswordInput id="password" value={password} onChange={setPassword} autoComplete="current-password" invalid={!!error} />
        </Field>
        <Button type="submit" block loading={loading} arrow>
          Sign in
        </Button>
      </form>
      <div className="my-5 flex items-center gap-3 text-[12px] text-ink-muted">
        <span className="h-px flex-1 bg-ink/10" /> or <span className="h-px flex-1 bg-ink/10" />
      </div>
      <Button
        variant="secondary"
        block
        leading={<KeyRound />}
        loading={passkey}
        onClick={async () => {
          // Passkeys are evaluated but not implemented by the backend yet (docs/authentication.md).
          if (BACKEND_ENABLED) return setError("Passkey sign-in isn't available yet. Use your email and password.");
          setPasskey(true);
          await wait(900);
          router.push("/dashboard");
        }}
      >
        Continue with a passkey
      </Button>
      <p className="mt-6 text-center text-[14px] text-ink-soft">
        New to PAYZEN?{" "}
        <Link href="/signup" className="font-semibold text-ink hover:underline">
          Create an account
        </Link>
      </p>
      {!BACKEND_ENABLED && <p className="mt-2 text-center text-[12px] text-ink-muted">Demo: any email and an 8+ character password works.</p>}
    </>
  );
}

export function SignupScreen() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [agree, setAgree] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const s = strength(password);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = "Tell us your name.";
    if (!EMAIL.test(email)) next.email = "Enter a valid email address.";
    // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_password -- a validation message, not a password
    if (password.length < 10 || s < 3) next.password = "Use 10+ characters with upper and lower case, a number and a symbol.";
    if (!agree) next.agree = "Please accept the terms to continue.";
    setErrors(next);
    if (Object.keys(next).length) return;
    setLoading(true);
    if (BACKEND_ENABLED) {
      try {
        await authApi.register({ email, password, displayName: name.trim() });
      } catch (err) {
        setLoading(false);
        if (err instanceof ApiError && err.code === "WEAK_PASSWORD") return setErrors({ password: err.message });
        return setErrors({ email: errorMessage(err) });
      }
      return router.push(`/verify-email?email=${encodeURIComponent(email)}`);
    }
    await wait(900);
    router.push(`/verify-email?email=${encodeURIComponent(email)}`);
  };

  return (
    <>
      <AuthHeading eyebrow="Get started" title="Create your account" sub="Your account is for sign-in and notifications. Your wallet keys stay on your device." />
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Full name" htmlFor="name" error={errors.name}>
          <Input id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" aria-invalid={!!errors.name} />
        </Field>
        <Field label="Email" htmlFor="email" error={errors.email}>
          <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" aria-invalid={!!errors.email} />
        </Field>
        <Field label="Password" htmlFor="password" error={errors.password}>
          <PasswordInput id="password" value={password} onChange={setPassword} autoComplete="new-password" invalid={!!errors.password} />
          <div className="mt-2 flex gap-1" aria-hidden>
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={cn("h-1 flex-1 rounded-full transition-colors", i < s ? (s < 2 ? "bg-danger" : s < 4 ? "bg-warning" : "bg-emerald") : "bg-ink/10")} />
            ))}
          </div>
          <p className="text-[12px] text-ink-muted" aria-live="polite">
            Strength: {["Too weak", "Weak", "Fair", "Good", "Strong"][s]}
          </p>
        </Field>
        <label className="flex items-start gap-3 text-[13.5px] text-ink-soft">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 size-4 accent-emerald" aria-invalid={!!errors.agree} />
          <span>
            I agree to the <Link href="/legal/terms" className="font-medium text-ink underline-offset-2 hover:underline">Terms</Link> and <Link href="/legal/privacy" className="font-medium text-ink underline-offset-2 hover:underline">Privacy Policy</Link>.
          </span>
        </label>
        {errors.agree && <p className="text-[12.5px] text-danger">{errors.agree}</p>}
        <Button type="submit" block loading={loading} arrow>
          Create account
        </Button>
      </form>
      <p className="mt-6 text-center text-[14px] text-ink-soft">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-ink hover:underline">
          Sign in
        </Link>
      </p>
    </>
  );
}

export function ForgotScreen() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  if (sent)
    return (
      <div className="text-center">
        <span className="mx-auto grid size-16 place-items-center rounded-full bg-emerald/12">
          <MailOpen className="size-7 text-emerald-deep" />
        </span>
        <AuthHeading title="Check your inbox" sub={<>If an account exists for <strong className="font-medium text-ink">{email}</strong>, we&apos;ve sent a link to reset your password.</>} />
        <p className="-mt-3 mb-6 rounded-2xl bg-mist p-4 text-left text-[13px] text-ink-soft">
          Resetting your password doesn&apos;t affect your wallet. Wallets are restored with your recovery phrase, which PAYZEN never has.
        </p>
        <Button href="/login" block variant="secondary">
          Back to sign in
        </Button>
      </div>
    );
  return (
    <>
      <AuthHeading title="Reset your password" sub="Enter your email and we'll send you a reset link." />
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!EMAIL.test(email)) return setError("Enter a valid email address.");
          setError(null);
          setLoading(true);
          if (BACKEND_ENABLED) {
            try {
              await authApi.forgotPassword(email);
            } catch (err) {
              setLoading(false);
              return setError(errorMessage(err));
            }
            return setSent(true);
          }
          await wait(800);
          setSent(true);
        }}
        className="space-y-4"
        noValidate
      >
        <Field label="Email" htmlFor="email" error={error ?? undefined}>
          <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" aria-invalid={!!error} />
        </Field>
        <Button type="submit" block loading={loading}>
          Send reset link
        </Button>
      </form>
      <p className="mt-6 text-center text-[14px]">
        <Link href="/login" className="font-semibold text-ink hover:underline">
          Back to sign in
        </Link>
      </p>
    </>
  );
}

function useCountdown(seconds: number) {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((l) => l - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return [left, () => setLeft(seconds)] as const;
}

export function VerifyEmailScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const email = params.get("email") ?? "your email";
  const [left, restart] = useCountdown(30);
  const [checking, setChecking] = useState(false);
  return (
    <div>
      <span className="mb-6 grid size-16 place-items-center rounded-full bg-emerald/12">
        <MailCheck className="size-7 text-emerald-deep" />
      </span>
      <AuthHeading
        title="Verify your email"
        sub={
          BACKEND_ENABLED ? (
            <>We sent a 6-digit code to <strong className="font-medium text-ink">{email}</strong>. Enter it to confirm it&apos;s you.</>
          ) : (
            <>We sent a verification link to <strong className="font-medium text-ink">{email}</strong>. Open it to confirm it&apos;s you.</>
          )
        }
      />
      <Button
        block
        loading={checking}
        onClick={async () => {
          setChecking(true);
          if (BACKEND_ENABLED) return router.push(`/verify-otp?email=${encodeURIComponent(email)}&next=/onboarding&mode=email`);
          await wait(900);
          router.push(`/verify-otp?email=${encodeURIComponent(email)}&next=/onboarding`);
        }}
      >
        {BACKEND_ENABLED ? "Enter the code" : <>I&apos;ve verified my email</>}
      </Button>
      <Button
        variant="ghost"
        block
        className="mt-2"
        disabled={left > 0}
        onClick={() => {
          if (BACKEND_ENABLED) void authApi.resendVerification(email).catch(() => undefined);
          restart();
        }}
      >
        {left > 0 ? `Resend ${BACKEND_ENABLED ? "code" : "link"} in ${left}s` : `Resend ${BACKEND_ENABLED ? "code" : "link"}`}
      </Button>
      {!BACKEND_ENABLED && <p className="mt-4 text-center text-[12px] text-ink-muted">Demo: no email is actually sent.</p>}
    </div>
  );
}

export function OtpScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") ?? "/dashboard";
  const email = params.get("email") ?? "you";
  /** Backend mode: "email" = sign-up verification; "mfa" = authenticator step of a sign-in; otherwise a new-device sign-in challenge. */
  const mode = params.get("mode");
  const mfa = BACKEND_ENABLED && mode === "mfa";
  const [backup, setBackup] = useState("");
  const [useBackup, setUseBackup] = useState(false);
  const challenge = params.get("challenge");
  const [digits, setDigits] = useState<string[]>(Array(6).fill(""));
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "checking" | "ok">("idle");
  const [left, restart] = useCountdown(30);
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  const fail = (message: string) => {
    setState("idle");
    setError(message);
    setDigits(Array(6).fill(""));
    refs.current[0]?.focus();
  };

  const verify = async (code: string) => {
    setState("checking");
    if (BACKEND_ENABLED) {
      try {
        if (mode === "email") await authApi.verifyEmail({ email, code });
        else if (challenge && mfa) await authApi.verifyLoginMfa({ challengeId: challenge, code });
        else if (challenge) await authApi.verifyLogin({ challengeId: challenge, code });
        else return fail("This sign-in has expired. Go back and sign in again.");
      } catch (err) {
        return fail(errorMessage(err, "That code isn't right. Check the latest message and try again."));
      }
      setState("ok");
      await wait(400);
      return router.push(next);
    }
    await wait(800);
    if (code === "000000") {
      setState("idle");
      setError("That code isn't right. Check the latest message and try again.");
      setDigits(Array(6).fill(""));
      refs.current[0]?.focus();
      return;
    }
    setState("ok");
    await wait(500);
    router.push(next);
  };

  const setAt = (i: number, v: string) => {
    const clean = v.replace(/\D/g, "");
    if (clean.length > 1) {
      const arr = clean.slice(0, 6).split("");
      const filled = [...arr, ...Array(6 - arr.length).fill("")];
      setDigits(filled);
      refs.current[Math.min(arr.length, 5)]?.focus();
      if (arr.length === 6) void verify(arr.join(""));
      return;
    }
    const nextDigits = [...digits];
    nextDigits[i] = clean;
    setDigits(nextDigits);
    setError(null);
    if (clean && i < 5) refs.current[i + 1]?.focus();
    if (nextDigits.every((d) => d)) void verify(nextDigits.join(""));
  };

  return (
    <div>
      <AuthHeading
        eyebrow="Two-step verification"
        title="Enter your code"
        sub={mfa ? (useBackup ? "Enter one of the backup codes you saved when you turned on two-step verification. Each works once." : "Open your authenticator app and enter the 6-digit code for PAYZEN.") : <>We sent a 6-digit code to <strong className="font-medium text-ink">{email}</strong>.</>}
      />
      {mfa && useBackup ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (backup.trim()) void verify(backup.trim());
          }}
        >
          <Field label="Backup code" htmlFor="backup-code" error={error ?? undefined}>
            <Input id="backup-code" value={backup} onChange={(e) => setBackup(e.target.value)} placeholder="XXXXX-XXXXX" autoComplete="one-time-code" disabled={state !== "idle"} autoFocus />
          </Field>
          <Button type="submit" block loading={state === "checking"} disabled={!backup.trim()}>
            Continue
          </Button>
        </form>
      ) : (
        <fieldset>
          <legend className="sr-only">One-time code</legend>
          <div className="flex justify-between gap-2" onPaste={(e) => { e.preventDefault(); setAt(0, e.clipboardData.getData("text")); }}>
            {digits.map((d, i) => (
              <input
                key={i}
                ref={(el) => {
                  refs.current[i] = el;
                }}
                value={d}
                inputMode="numeric"
                autoComplete={i === 0 ? "one-time-code" : "off"}
                maxLength={6}
                aria-label={`Digit ${i + 1}`}
                aria-invalid={!!error}
                disabled={state !== "idle"}
                onChange={(e) => setAt(i, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Backspace" && !digits[i] && i > 0) refs.current[i - 1]?.focus();
                }}
                className={cn(
                  "h-14 w-full min-w-0 rounded-2xl bg-card text-center text-[24px] font-medium ring-1 outline-none transition-shadow focus:ring-2 focus:ring-emerald/60",
                  error ? "ring-danger/60" : "ring-ink/10",
                  state === "ok" && "ring-emerald",
                )}
              />
            ))}
          </div>
        </fieldset>
      )}
      <div className="mt-3 min-h-5 text-[13px]" aria-live="polite">
        {error && !(mfa && useBackup) && <p className="text-danger">{error}</p>}
        {state === "checking" && <p className="text-ink-muted">Verifying…</p>}
        {state === "ok" && (
          <p className="flex items-center gap-1.5 text-emerald-deep">
            <CheckCircle2 className="size-4" /> Verified
          </p>
        )}
      </div>
      {mfa ? (
        <Button
          variant="ghost"
          block
          className="mt-4"
          onClick={() => {
            setUseBackup((v) => !v);
            setError(null);
          }}
        >
          {useBackup ? "Use your authenticator app" : "Use a backup code instead"}
        </Button>
      ) : (
        <Button
          variant="ghost"
          block
          className="mt-4"
          disabled={left > 0}
          onClick={() => {
            if (BACKEND_ENABLED && mode === "email") void authApi.resendVerification(email).catch(() => undefined);
            // A new sign-in code needs the password again, so send the user back to sign in.
            else if (BACKEND_ENABLED) return router.push("/login");
            restart();
          }}
        >
          {left > 0 ? `Resend code in ${left}s` : "Resend code"}
        </Button>
      )}
      {!BACKEND_ENABLED && <p className="mt-2 text-center text-[12px] text-ink-muted">Demo: any 6 digits work except 000000, which shows the error state.</p>}
    </div>
  );
}

export function ResetPasswordScreen() {
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";
  const [password, setPassword] = useState("");
  /** Asked for only when the account uses two-step verification (the server answers MFA_REQUIRED). */
  const [code, setCode] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const s = strength(password);

  if (done)
    return (
      <div className="text-center">
        <span className="mx-auto grid size-16 place-items-center rounded-full bg-emerald/12">
          <CheckCircle2 className="size-7 text-emerald-deep" />
        </span>
        <AuthHeading title="Password updated" sub="You've been signed out everywhere. Sign in with your new password." />
        <Button block onClick={() => router.push("/login")}>
          Sign in
        </Button>
      </div>
    );

  return (
    <>
      <AuthHeading title="Choose a new password" sub="This changes how you sign in to PAYZEN. It doesn't affect your wallets or recovery phrase." />
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!token) return setError("This reset link is incomplete. Request a new one.");
          if (password.length < 10 || s < 3) return setError("Use 10+ characters with upper and lower case, a number and a symbol.");
          setError(null);
          setLoading(true);
          if (!BACKEND_ENABLED) {
            await wait(800);
            return setDone(true);
          }
          try {
            await authApi.resetPassword({ token, password, ...(needsCode && code.trim() ? { code: code.trim() } : {}) });
            setDone(true);
          } catch (err) {
            setLoading(false);
            if (err instanceof ApiError && err.code === "MFA_REQUIRED") {
              setNeedsCode(true);
              return setError(null);
            }
            setError(errorMessage(err));
          }
        }}
        className="space-y-4"
        noValidate
      >
        <Field label="New password" htmlFor="password" error={error ?? undefined}>
          <PasswordInput id="password" value={password} onChange={setPassword} autoComplete="new-password" invalid={!!error} />
        </Field>
        {needsCode && (
          <Field label="Authenticator or backup code" htmlFor="reset-code" hint="Your account uses two-step verification, so resetting the password needs a code too.">
            <Input id="reset-code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" />
          </Field>
        )}
        <Button type="submit" block loading={loading} disabled={needsCode && !code.trim()}>
          Update password
        </Button>
      </form>
      <p className="mt-6 text-center text-[14px]">
        <Link href="/forgot-password" className="font-semibold text-ink hover:underline">
          Request a new link
        </Link>
      </p>
    </>
  );
}
