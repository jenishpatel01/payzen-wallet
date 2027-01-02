"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AtSign, KeyRound, Mail, Phone, Trash2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Pill, Select } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { GlassOTP, type GlassOTPStatus } from "@/components/ui/glass-otp";
import { ApiError, errorMessage } from "@/lib/api/client";
import { authApi } from "@/lib/api/auth";
import { usersApi } from "@/lib/api/endpoints";
import type { PhoneCountry, UserMe, UsernameAvailability } from "@/lib/api/types";
import { useLive } from "@/lib/live/session";
import { toast } from "@/lib/store/toast";
import { checkUsername, passwordProblems, USERNAME_HINT } from "@/lib/account-input";

/**
 * Account identity, live mode only: names, @username, email, phone, password and deletion. Every change is
 * checked and stored by the server; sensitive ones ask for a recent sign-in (the reauthentication
 * dialog opens by itself, see lib/api/client.ts).
 */
export function AccountSection() {
  const [me, setMe] = useState<UserMe | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const refresh = () => {
    setVersion((v) => v + 1);
    void useLive.getState().sync(["profile"]);
  };

  useEffect(() => {
    let live = true;
    usersApi.me().then(
      (m) => live && (setMe(m), setLoadError(null)),
      (e) => live && setLoadError(errorMessage(e)),
    );
    return () => {
      live = false;
    };
  }, [version]);

  if (!me) return <p className="text-[14px] text-ink-muted">{loadError ?? "Loading your account…"}</p>;
  return (
    <div className="space-y-6">
      <NamesForm key={`names-${version}`} me={me} onSaved={setMe} />
      <UsernameField key={`user-${version}`} current={me.profile.username} onSaved={refresh} />
      <EmailRow me={me} onChanged={refresh} />
      <PhoneRow me={me} onChanged={refresh} />
      <PasswordForm />
      <DeleteAccount />
    </div>
  );
}

function Row({ icon: Icon, title, children }: { icon: typeof Mail; title: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-line pt-5 first:border-0 first:pt-0">
      <p className="mb-3 flex items-center gap-2 text-[15px] font-medium">
        <Icon className="size-4 text-emerald-deep" aria-hidden /> {title}
      </p>
      {children}
    </div>
  );
}

// ── Names ────────────────────────────────────────────────────────────────

function NamesForm({ me, onSaved }: { me: UserMe; onSaved: (m: UserMe) => void }) {
  const [form, setForm] = useState({ firstName: me.profile.firstName ?? "", lastName: me.profile.lastName ?? "", nickname: me.profile.nickname ?? "" });
  const [busy, setBusy] = useState(false);
  const dirty = form.firstName !== (me.profile.firstName ?? "") || form.lastName !== (me.profile.lastName ?? "") || form.nickname !== (me.profile.nickname ?? "");
  const save = async () => {
    setBusy(true);
    try {
      const blank = (s: string) => (s.trim() ? s.trim() : null);
      onSaved(await usersApi.updateProfile({ firstName: blank(form.firstName), lastName: blank(form.lastName), nickname: blank(form.nickname) }));
      toast.success("Name saved");
    } catch (e) {
      toast.danger("Couldn't save your name", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Row icon={UserRound} title="Name">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="First name" htmlFor="acc-first">
          <Input id="acc-first" autoComplete="given-name" maxLength={50} value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
        </Field>
        <Field label="Last name" htmlFor="acc-last">
          <Input id="acc-last" autoComplete="family-name" maxLength={50} value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
        </Field>
        <Field label="Nickname" hint="What PAYZEN calls you. Only you see it." htmlFor="acc-nick">
          <Input id="acc-nick" autoComplete="nickname" maxLength={40} value={form.nickname} onChange={(e) => setForm({ ...form, nickname: e.target.value })} />
        </Field>
      </div>
      <Button size="sm" className="mt-3" disabled={!dirty} loading={busy} onClick={() => void save()}>
        Save name
      </Button>
    </Row>
  );
}

// ── Username with a live availability check ────────────────────────────────

function UsernameField({ current, onSaved }: { current: string | null; onSaved: () => void }) {
  const [value, setValue] = useState(current ?? "");
  const [result, setResult] = useState<UsernameAvailability | null>(null);
  const [busy, setBusy] = useState(false);
  const local = checkUsername(value);

  useEffect(() => {
    if (local.problem || local.username === current) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      usersApi.usernameAvailability(local.username, ctrl.signal).then(setResult, () => undefined);
    }, 350);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [local.username, local.problem, current]);

  // Only trust an answer for what is in the box right now.
  const answer = result?.username === local.username ? result : null;
  const status = local.problem
    ? { tone: "danger" as const, text: local.problem }
    : local.username === current
      ? { tone: "neutral" as const, text: "This is your username." }
      : !answer
        ? { tone: "neutral" as const, text: "Checking…" }
        : answer.available
          ? { tone: "success" as const, text: `@${answer.username} is available.` }
          : { tone: "danger" as const, text: answer.reason === "reserved" ? "That name is reserved." : answer.reason === "taken" ? "Someone already has that username." : USERNAME_HINT };

  const claim = async () => {
    setBusy(true);
    try {
      await usersApi.claimUsername(local.username);
      toast.success(`You're @${local.username}`);
      onSaved();
    } catch (e) {
      toast.danger("Couldn't save the username", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Row icon={AtSign} title="Username">
      <Field label="@username" hint={value ? undefined : USERNAME_HINT} htmlFor="acc-username">
        <Input id="acc-username" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={21} value={value} onChange={(e) => setValue(e.target.value)} aria-describedby="acc-username-status" />
      </Field>
      {value && (
        <p id="acc-username-status" role="status" className={`mt-1.5 text-[13px] ${status.tone === "danger" ? "text-danger" : status.tone === "success" ? "text-emerald-deep" : "text-ink-muted"}`}>
          {status.text}
        </p>
      )}
      <Button size="sm" className="mt-3" disabled={!answer?.available || answer.reason === "current"} loading={busy} onClick={() => void claim()}>
        {current ? "Change username" : "Claim username"}
      </Button>
    </Row>
  );
}

// ── Code entry shared by email and phone ──────────────────────────────────

function CodeStep({ label, sentTo, onSubmit, onResend }: { label: string; sentTo: string; onSubmit: (code: string) => Promise<void>; onResend: () => Promise<void> }) {
  const [code, setCode] = useState("");
  const [status, setStatus] = useState<GlassOTPStatus>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const submit = async (c: string) => {
    setStatus("verifying");
    setMessage("Checking…");
    try {
      await onSubmit(c);
      setStatus("success");
      setMessage("Confirmed");
    } catch (e) {
      setStatus("error");
      setMessage(e instanceof ApiError && e.code === "INVALID_CODE" ? "That code is incorrect or has expired." : errorMessage(e));
      setCode("");
      requestAnimationFrame(() => input.current?.focus());
    }
  };
  return (
    <div className="space-y-4">
      <p className="text-[14px] text-ink-soft">
        We sent a 6-digit code to <span className="font-medium text-ink">{sentTo}</span>.
      </p>
      <GlassOTP
        ref={input}
        value={code}
        onChange={(v) => {
          setCode(v);
          if (status === "error") {
            setStatus("idle");
            setMessage(null);
          }
        }}
        onComplete={(v) => void submit(v)}
        status={status}
        message={message}
        label={label}
        autoFocus
      />
      <Button size="sm" variant="ghost" disabled={status === "verifying" || status === "success"} onClick={() => void onResend().then(() => toast.info("New code sent"), (e) => toast.danger("Couldn't send a new code", errorMessage(e)))}>
        Send a new code
      </Button>
    </div>
  );
}

// ── Email ────────────────────────────────────────────────────────────────

function EmailRow({ me, onChanged }: { me: UserMe; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"enter" | "code">("enter");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = me.pendingEmail ?? null;

  const start = (resume: boolean) => {
    setEmail(resume && pending ? pending.value : "");
    setStep(resume && pending ? "code" : "enter");
    setError(null);
    setOpen(true);
  };
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await usersApi.requestEmailChange(email);
      setStep("code");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    await usersApi.cancelEmailChange().catch(() => undefined);
    setOpen(false);
    onChanged();
  };

  return (
    <Row icon={Mail} title="Email">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex flex-wrap items-center gap-2 text-[14px]">
          {me.email} {me.emailVerified ? <Pill tone="emerald">Verified</Pill> : <Pill tone="warning">Not verified</Pill>}
        </p>
        <div className="flex gap-2">
          {pending && (
            <Button size="sm" variant="soft" onClick={() => start(true)}>
              Enter code for {pending.value}
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={() => start(false)}>
            Change email
          </Button>
        </div>
      </div>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Change email"
        description="We'll send a code to the new address. Your email changes only when you enter it, and other sessions are signed out."
        size="sm"
        footer={
          step === "enter" ? (
            <Button block disabled={!/^\S+@\S+\.\S+$/.test(email.trim())} loading={busy} onClick={() => void send()}>
              Send code
            </Button>
          ) : (
            <Button block variant="ghost" onClick={() => void cancel()}>
              Cancel the change
            </Button>
          )
        }
      >
        {step === "enter" ? (
          <Field label="New email address" htmlFor="acc-new-email" error={error}>
            <Input id="acc-new-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
        ) : (
          <CodeStep
            label="6-digit code from the new address"
            sentTo={email.trim().toLowerCase()}
            onResend={async () => void (await usersApi.requestEmailChange(email))}
            onSubmit={async (code) => {
              const r = await usersApi.confirmEmailChange(code);
              toast.success("Email changed", r.otherSessionsRevoked ? `Signed out ${r.otherSessionsRevoked} other session${r.otherSessionsRevoked === 1 ? "" : "s"}.` : undefined);
              setOpen(false);
              onChanged();
            }}
          />
        )}
      </Sheet>
    </Row>
  );
}

// ── Phone ────────────────────────────────────────────────────────────────

function PhoneRow({ me, onChanged }: { me: UserMe; onChanged: () => void }) {
  const phone = me.phone ?? { number: null, verified: false, pending: null };
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"enter" | "code">("enter");
  const [countries, setCountries] = useState<PhoneCountry[] | null>(null);
  const [form, setForm] = useState({ country: "", number: "" });
  const [sentTo, setSentTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  const start = () => {
    setStep("enter");
    setError(null);
    setOpen(true);
    if (!countries)
      usersApi.phoneCountries().then(
        (list) => {
          setCountries(list);
          setForm((f) => (f.country ? f : { ...f, country: guessCountry(list) }));
        },
        (e) => setError(errorMessage(e)),
      );
  };
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await usersApi.requestPhone(form.country, form.number);
      setSentTo(r.pendingPhone);
      setStep("code");
    } catch (e) {
      if (e instanceof ApiError && e.code === "SMS_UNAVAILABLE") setUnavailable(true);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    try {
      await usersApi.removePhone();
      toast.success("Phone number removed");
      onChanged();
    } catch (e) {
      toast.danger("Couldn't remove the number", errorMessage(e));
    }
  };

  return (
    <Row icon={Phone} title="Phone">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex flex-wrap items-center gap-2 text-[14px]">
          {phone.number ? (
            <>
              <span className="font-mono">{phone.number}</span> <Pill tone="emerald">Verified</Pill>
            </>
          ) : (
            <span className="text-ink-muted">No phone number. It&apos;s optional and not used to sign in.</span>
          )}
        </p>
        <div className="flex gap-2">
          {phone.number && (
            <Button size="sm" variant="ghost" onClick={() => void remove()}>
              Remove
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={start}>
            {phone.number ? "Change number" : "Add number"}
          </Button>
        </div>
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title={phone.number ? "Change phone number" : "Add phone number"} description="We'll text you a code. The number is saved only after you enter it." size="sm"
        footer={step === "enter" && !unavailable ? (
          <Button block disabled={!form.country || form.number.replace(/\D/g, "").length < 4} loading={busy} onClick={() => void send()}>
            Send code
          </Button>
        ) : undefined}
      >
        {unavailable ? (
          <p role="alert" className="rounded-2xl bg-mist p-4 text-[14px] text-ink-soft">
            Text messages aren&apos;t set up on this PAYZEN server yet, so phone numbers can&apos;t be verified. Nothing was saved.
          </p>
        ) : step === "enter" ? (
          <div className="space-y-3">
            <Field label="Country" htmlFor="acc-country">
              <Select id="acc-country" value={form.country} disabled={!countries} onChange={(e) => setForm({ ...form, country: e.target.value })}>
                {!countries && <option value="">Loading…</option>}
                {countries?.map((c) => (
                  <option key={c.country} value={c.country}>
                    {c.name} (+{c.callingCode})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Phone number" htmlFor="acc-phone" error={error}>
              <Input id="acc-phone" type="tel" inputMode="tel" autoComplete="tel-national" maxLength={30} value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} />
            </Field>
          </div>
        ) : (
          <CodeStep
            label="6-digit code from the text message"
            sentTo={sentTo}
            onResend={async () => void (await usersApi.requestPhone(form.country, form.number))}
            onSubmit={async (code) => {
              await usersApi.confirmPhone(code);
              toast.success("Phone number verified");
              setOpen(false);
              onChanged();
            }}
          />
        )}
      </Sheet>
    </Row>
  );
}

/** The browser's region, when it is in the list; otherwise the first country. */
function guessCountry(list: PhoneCountry[]) {
  const region = typeof navigator !== "undefined" ? navigator.language.split("-")[1]?.toUpperCase() : undefined;
  return list.find((c) => c.country === region)?.country ?? list[0]?.country ?? "";
}

// ── Password ─────────────────────────────────────────────────────────────

function PasswordForm() {
  const [form, setForm] = useState({ current: "", next: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const problems = passwordProblems(form.next, form.confirm);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await authApi.changePassword({ currentPassword: form.current, newPassword: form.next });
      setForm({ current: "", next: "", confirm: "" });
      toast.success("Password changed", r.otherSessionsRevoked ? `Signed out ${r.otherSessionsRevoked} other session${r.otherSessionsRevoked === 1 ? "" : "s"}.` : undefined);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Row icon={KeyRound} title="Password">
      <form
        className="grid gap-3 sm:grid-cols-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!problems.length && form.current) void save();
        }}
      >
        <Field label="Current password" htmlFor="acc-pw-current" error={error}>
          <Input id="acc-pw-current" type="password" autoComplete="current-password" value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} />
        </Field>
        <Field label="New password" htmlFor="acc-pw-new" hint="10+ characters with upper and lower case, a number and a symbol." error={form.next ? problems.find((p) => p.field === "next")?.message : undefined}>
          <Input id="acc-pw-new" type="password" autoComplete="new-password" value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} />
        </Field>
        <Field label="Confirm new password" htmlFor="acc-pw-confirm" error={form.confirm ? problems.find((p) => p.field === "confirm")?.message : undefined}>
          <Input id="acc-pw-confirm" type="password" autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
        </Field>
        <div className="sm:col-span-3">
          <Button size="sm" type="submit" disabled={!form.current || problems.length > 0} loading={busy}>
            Change password
          </Button>
          <p className="mt-2 text-[12.5px] text-ink-muted">Other sessions are signed out. Your wallets aren&apos;t affected: PAYZEN never holds your keys.</p>
        </div>
      </form>
    </Row>
  );
}

// ── Delete account ───────────────────────────────────────────────────────

function DeleteAccount() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    if (busy) return;
    setOpen(false);
    setPassword("");
    setSaved(false);
    setError(null);
  };
  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await usersApi.deleteAccount(password);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
      return;
    }
    // The server has already ended every session. Wallet keys saved in this browser are left alone.
    useLive.getState().markSignedOut();
    toast.success("Account deleted");
    router.replace("/login");
  };

  return (
    <Row icon={Trash2} title="Delete account">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-prose text-[14px] text-ink-muted">Closes your PAYZEN account for good and signs you out everywhere.</p>
        <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
          Delete account…
        </Button>
      </div>
      <Sheet open={open} onClose={close} title="Delete your account?" description="This can't be undone." size="sm">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (password && saved && !busy) void remove();
          }}
        >
          <ul className="list-disc space-y-1.5 rounded-2xl bg-mist p-4 pl-8 text-[13.5px] text-ink-soft">
            <li>You can&apos;t sign in to this account again, and your @username is released.</li>
            <li>Your personal details are erased after a waiting period. Transaction and security records are kept.</li>
            <li>Your funds don&apos;t move: PAYZEN never holds your keys. A new account can&apos;t open wallets saved here, so you&apos;ll need each recovery phrase to use them again.</li>
          </ul>
          <label className="flex items-start gap-2.5 text-[13.5px]">
            <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="mt-0.5 size-4 accent-emerald" />
            <span>I have the recovery phrase of every wallet I want to keep.</span>
          </label>
          <Field label="Your password" htmlFor="acc-delete-pw" error={error}>
            <Input id="acc-delete-pw" type="password" autoComplete="current-password" maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Button block type="submit" variant="destructive" disabled={!password || !saved} loading={busy}>
            Delete my account
          </Button>
        </form>
      </Sheet>
    </Row>
  );
}
