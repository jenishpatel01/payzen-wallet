import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, StyleSheet, Switch, View } from "react-native";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { AtSign, KeyRound, Mail, Phone, Search, Trash2, UserRound } from "@/components/icons";
import { Button, Card, EmptyState, ErrorState, Field, GlassOTP, ListSkeleton, Notice, PressScale, Screen, Sheet, Txt, type GlassOTPInput, type GlassOTPStatus } from "@/components/ui";
import { ApiError, errorMessage } from "@/lib/api/client";
import { auth, users } from "@/lib/api/endpoints";
import type { PhoneCountry, UserMe, UsernameAvailability } from "@/lib/api/types";
import { checkUsername, passwordProblems, USERNAME_HINT } from "@/lib/account-input";
import { useLeaveAccount } from "@/lib/leave-account";
import { forgetPushToken } from "@/lib/push";
import { withReauth } from "@/lib/reauth";
import { useApp } from "@/store/app";
import { radius, space, useTheme } from "@/theme";

/**
 * Account details (live mode): names, @username, email, phone, password and deletion. The server checks and
 * stores everything; email and phone changes need a recent sign-in, asked for here when needed.
 */
export default function AccountDetails() {
  const mode = useApp((s) => s.mode);
  const qc = useQueryClient();
  const [me, setMe] = useState<UserMe | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [version, setVersion] = useState(0);
  const reauth = useReauth();

  useEffect(() => {
    if (mode !== "live") return;
    let live = true;
    users.me().then(
      (m) => live && (setMe(m), setError(null)),
      (e) => live && setError(e),
    );
    return () => {
      live = false;
    };
  }, [mode, version]);

  const refresh = () => {
    setVersion((v) => v + 1);
    void qc.invalidateQueries({ queryKey: ["live", "profile"] });
  };

  if (mode !== "live")
    return (
      <Screen title="Account details">
        <EmptyState title="Sign in to edit your account" body="Preview mode uses a sample profile. Your name, email, phone and password live on your PAYZEN account." />
      </Screen>
    );

  return (
    <Screen title="Account details">
      {!me ? (
        error ? <ErrorState error={error} onRetry={() => setVersion((v) => v + 1)} /> : <ListSkeleton rows={4} />
      ) : (
        <View style={{ gap: space.lg }}>
          <NamesCard key={`n${version}`} me={me} onSaved={setMe} />
          <UsernameCard key={`u${version}`} current={me.profile.username} onSaved={refresh} />
          <EmailCard me={me} guarded={reauth.guarded} onChanged={refresh} />
          <PhoneCard me={me} guarded={reauth.guarded} onChanged={refresh} />
          <PasswordCard />
          <DeleteCard />
        </View>
      )}
      {reauth.sheet}
    </Screen>
  );
}

function Section({ icon: Icon, title, children }: { icon: typeof Mail; title: string; children: ReactNode }) {
  const { c } = useTheme();
  return (
    <Card style={{ gap: space.md }}>
      <View style={styles.sectionHead}>
        <Icon size={18} color={c.accent} />
        <Txt v="title3">{title}</Txt>
      </View>
      {children}
    </Card>
  );
}

// ── Recent sign-in ─────────────────────────────────────────────────────────

type Guarded = <T>(fn: () => Promise<T>) => Promise<T>;

/** Runs a sensitive call; if the server wants a recent sign-in, asks for the password (and code) and retries once. */
function useReauth(): { guarded: Guarded; sheet: ReactNode } {
  const [pending, setPending] = useState<((ok: boolean) => void) | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [needCode, setNeedCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = () =>
    new Promise<boolean>((resolve) => {
      setPassword("");
      setCode("");
      setNeedCode(false);
      setError(null);
      setPending(() => resolve);
    });
  const guarded: Guarded = (fn) => withReauth(fn, ask);
  const finish = (ok: boolean) => {
    pending?.(ok);
    setPending(null);
  };
  const confirm = async () => {
    setBusy(true);
    try {
      await auth.reauthenticate({ password, code: needCode ? code.trim() : undefined });
      finish(true);
    } catch (e) {
      if (e instanceof ApiError && e.code === "MFA_REQUIRED") {
        setNeedCode(true);
        setError(null);
      } else setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const sheet = (
    <Sheet visible={pending !== null} onClose={() => finish(false)} title="Confirm it's you" subtitle="Enter your PAYZEN password to make this change.">
      <View style={{ gap: space.md }}>
        <Field label="Password" secureTextEntry autoComplete="current-password" textContentType="password" value={password} onChangeText={setPassword} error={needCode ? null : error} autoFocus />
        {needCode && <Field label="Authenticator or backup code" autoComplete="one-time-code" textContentType="oneTimeCode" autoCapitalize="none" value={code} onChangeText={setCode} error={error} />}
        <Button label="Confirm" loading={busy} disabled={!password || (needCode && !code.trim())} onPress={() => void confirm()} />
      </View>
    </Sheet>
  );
  return { guarded, sheet };
}

// ── Names ────────────────────────────────────────────────────────────────

function NamesCard({ me, onSaved }: { me: UserMe; onSaved: (m: UserMe) => void }) {
  const [form, setForm] = useState({ firstName: me.profile.firstName ?? "", lastName: me.profile.lastName ?? "", nickname: me.profile.nickname ?? "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = form.firstName !== (me.profile.firstName ?? "") || form.lastName !== (me.profile.lastName ?? "") || form.nickname !== (me.profile.nickname ?? "");
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const blank = (s: string) => (s.trim() ? s.trim() : null);
      onSaved(await users.updateProfile({ firstName: blank(form.firstName), lastName: blank(form.lastName), nickname: blank(form.nickname) }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section icon={UserRound} title="Name">
      <Field label="First name" autoComplete="given-name" textContentType="givenName" maxLength={50} value={form.firstName} onChangeText={(firstName) => setForm({ ...form, firstName })} />
      <Field label="Last name" autoComplete="family-name" textContentType="familyName" maxLength={50} value={form.lastName} onChangeText={(lastName) => setForm({ ...form, lastName })} />
      <Field label="Nickname" hint="What PAYZEN calls you. Only you see it." textContentType="nickname" maxLength={40} value={form.nickname} onChangeText={(nickname) => setForm({ ...form, nickname })} error={error} />
      <Button label="Save name" size="sm" block={false} disabled={!dirty} loading={busy} onPress={() => void save()} />
    </Section>
  );
}

// ── Username ─────────────────────────────────────────────────────────────

function UsernameCard({ current, onSaved }: { current: string | null; onSaved: () => void }) {
  const { c } = useTheme();
  const [value, setValue] = useState(current ?? "");
  const [result, setResult] = useState<UsernameAvailability | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const local = checkUsername(value);

  useEffect(() => {
    if (local.problem || !local.username || local.username === current) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      users.usernameAvailability(local.username, { signal: ctrl.signal }).then(setResult, () => undefined);
    }, 350);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [local.username, local.problem, current]);

  const answer = result?.username === local.username ? result : null;
  const status = !value
    ? { tone: "muted", text: USERNAME_HINT }
    : local.problem
      ? { tone: "bad", text: local.problem }
      : local.username === current
        ? { tone: "muted", text: "This is your username." }
        : !answer
          ? { tone: "muted", text: "Checking…" }
          : answer.available
            ? { tone: "good", text: `@${answer.username} is available.` }
            : { tone: "bad", text: answer.reason === "reserved" ? "That name is reserved." : answer.reason === "taken" ? "Someone already has that username." : USERNAME_HINT };

  const claim = async () => {
    setBusy(true);
    setError(null);
    try {
      await users.claimUsername(local.username);
      onSaved();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section icon={AtSign} title="Username">
      <Field label="@username" autoCapitalize="none" autoCorrect={false} maxLength={21} value={value} onChangeText={setValue} error={error} />
      <Txt v="small" accessibilityLiveRegion="polite" style={{ color: status.tone === "bad" ? c.negative : status.tone === "good" ? c.positive : c.textSecondary }}>
        {status.text}
      </Txt>
      <Button label={current ? "Change username" : "Claim username"} size="sm" block={false} disabled={!answer?.available || answer.reason === "current"} loading={busy} onPress={() => void claim()} />
    </Section>
  );
}

// ── Code entry ───────────────────────────────────────────────────────────

function CodeEntry({ label, sentTo, onSubmit, onResend }: { label: string; sentTo: string; onSubmit: (code: string) => Promise<void>; onResend: () => Promise<void> }) {
  const [code, setCode] = useState("");
  const [status, setStatus] = useState<GlassOTPStatus>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const input = useRef<GlassOTPInput>(null);
  const submit = async (value: string) => {
    setStatus("verifying");
    setMessage("Checking…");
    try {
      await onSubmit(value);
      setStatus("success");
      setMessage("Confirmed");
    } catch (e) {
      setStatus("error");
      setMessage(e instanceof ApiError && e.code === "INVALID_CODE" ? "That code is incorrect or has expired." : errorMessage(e));
      setCode("");
      input.current?.focus();
    }
  };
  return (
    <View style={{ gap: space.md }}>
      <Txt v="bodyRegular" c="textSecondary">
        We sent a 6-digit code to <Txt v="body">{sentTo}</Txt>.
      </Txt>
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
      <Button
        label="Send a new code"
        variant="ghost"
        size="sm"
        block={false}
        disabled={status === "verifying" || status === "success"}
        onPress={() => void onResend().then(() => setMessage("New code sent"), (e) => setMessage(errorMessage(e)))}
      />
    </View>
  );
}

// ── Email ────────────────────────────────────────────────────────────────

function EmailCard({ me, guarded, onChanged }: { me: UserMe; guarded: Guarded; onChanged: () => void }) {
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
      await guarded(() => users.requestEmailChange(email));
      setStep("code");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    await users.cancelEmailChange().catch(() => undefined);
    setOpen(false);
    onChanged();
  };

  return (
    <Section icon={Mail} title="Email">
      <Txt v="body">{me.email}</Txt>
      <Txt v="small" c={me.emailVerified ? "positive" : "warning"}>
        {me.emailVerified ? "Verified" : "Not verified"}
      </Txt>
      <View style={styles.buttons}>
        <Button label="Change email" variant="secondary" size="sm" block={false} onPress={() => start(false)} />
        {pending && <Button label={`Enter code for ${pending.value}`} variant="ghost" size="sm" block={false} onPress={() => start(true)} />}
      </View>
      <Sheet visible={open} onClose={() => setOpen(false)} title="Change email" subtitle="We'll send a code to the new address. Your email changes only when you enter it, and other sessions are signed out.">
        {step === "enter" ? (
          <View style={{ gap: space.md }}>
            <Field label="New email address" keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" value={email} onChangeText={setEmail} error={error} />
            <Button label="Send code" loading={busy} disabled={!/^\S+@\S+\.\S+$/.test(email.trim())} onPress={() => void send()} />
          </View>
        ) : (
          <View style={{ gap: space.md }}>
            <CodeEntry
              label="6-digit code from the new address"
              sentTo={email.trim().toLowerCase()}
              onResend={async () => void (await guarded(() => users.requestEmailChange(email)))}
              onSubmit={async (code) => {
                const r = await users.confirmEmailChange(code);
                setOpen(false);
                onChanged();
                Alert.alert("Email changed", r.otherSessionsRevoked ? `Other sessions were signed out (${r.otherSessionsRevoked}).` : "Your account now uses the new address.");
              }}
            />
            <Button label="Cancel the change" variant="ghost" onPress={() => void cancel()} />
          </View>
        )}
      </Sheet>
    </Section>
  );
}

// ── Phone ────────────────────────────────────────────────────────────────

function PhoneCard({ me, guarded, onChanged }: { me: UserMe; guarded: Guarded; onChanged: () => void }) {
  const { c } = useTheme();
  const phone = me.phone ?? { number: null, verified: false, pending: null };
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"enter" | "pick" | "code">("enter");
  const [countries, setCountries] = useState<PhoneCountry[] | null>(null);
  const [query, setQuery] = useState("");
  const [country, setCountry] = useState<PhoneCountry | null>(null);
  const [number, setNumber] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  const start = () => {
    setStep("enter");
    setError(null);
    setOpen(true);
    if (!countries)
      users.phoneCountries().then(
        (list) => {
          setCountries(list);
          setCountry((cur) => cur ?? list.find((x) => x.country === "IN") ?? list[0] ?? null);
        },
        (e) => setError(errorMessage(e)),
      );
  };
  const send = async () => {
    if (!country) return;
    setBusy(true);
    setError(null);
    try {
      const r = await guarded(() => users.requestPhone(country.country, number));
      setSentTo(r.pendingPhone);
      setStep("code");
    } catch (e) {
      if (e instanceof ApiError && e.code === "SMS_UNAVAILABLE") setUnavailable(true);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = () =>
    Alert.alert("Remove phone number?", "You can add it again later.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => void guarded(() => users.removePhone()).then(onChanged, (e) => Alert.alert("Couldn't remove the number", errorMessage(e))),
      },
    ]);

  const q = query.trim().toLowerCase();
  const matches = (countries ?? []).filter((x) => !q || x.name.toLowerCase().includes(q) || x.callingCode.startsWith(q.replace(/^\+/, ""))).slice(0, 40);

  return (
    <Section icon={Phone} title="Phone">
      {phone.number ? (
        <>
          <Txt v="mono">{phone.number}</Txt>
          <Txt v="small" c="positive">
            Verified
          </Txt>
        </>
      ) : (
        <Txt v="small" c="textSecondary">
          No phone number. It&apos;s optional and not used to sign in.
        </Txt>
      )}
      <View style={styles.buttons}>
        <Button label={phone.number ? "Change number" : "Add number"} variant="secondary" size="sm" block={false} onPress={start} />
        {phone.number && <Button label="Remove" variant="ghost" size="sm" block={false} onPress={remove} />}
      </View>
      <Sheet visible={open} onClose={() => setOpen(false)} title={phone.number ? "Change phone number" : "Add phone number"} subtitle="We'll text you a code. The number is saved only after you enter it.">
        {unavailable ? (
          <Notice tone="warning" title="Text messages aren't set up">
            This PAYZEN server can&apos;t send text messages yet, so phone numbers can&apos;t be verified. Nothing was saved.
          </Notice>
        ) : step === "pick" ? (
          <View style={{ gap: space.sm }}>
            <Field label="Search countries" autoFocus autoCorrect={false} value={query} onChangeText={setQuery} right={<Search size={18} color={c.textTertiary} />} />
            {matches.map((x) => (
              <PressScale
                key={x.country}
                onPress={() => {
                  setCountry(x);
                  setStep("enter");
                }}
                accessibilityRole="button"
                accessibilityLabel={`${x.name}, plus ${x.callingCode}`}
                style={[styles.countryRow, { borderColor: c.border }]}
              >
                <Txt v="body" style={{ flex: 1 }}>
                  {x.name}
                </Txt>
                <Txt v="mono" c="textSecondary">
                  +{x.callingCode}
                </Txt>
              </PressScale>
            ))}
          </View>
        ) : step === "enter" ? (
          <View style={{ gap: space.md }}>
            <PressScale onPress={() => setStep("pick")} disabled={!countries} accessibilityRole="button" accessibilityLabel={`Country: ${country?.name ?? "choose"}`} style={[styles.countryRow, { borderColor: c.borderStrong }]}>
              <Txt v="body" style={{ flex: 1 }}>
                {country ? country.name : countries ? "Choose a country" : "Loading countries…"}
              </Txt>
              {country && (
                <Txt v="mono" c="textSecondary">
                  +{country.callingCode}
                </Txt>
              )}
            </PressScale>
            <Field label="Phone number" keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" maxLength={30} value={number} onChangeText={setNumber} error={error} />
            <Button label="Send code" loading={busy} disabled={!country || number.replace(/\D/g, "").length < 4} onPress={() => void send()} />
          </View>
        ) : (
          <CodeEntry
            label="6-digit code from the text message"
            sentTo={sentTo}
            onResend={async () => void (country && (await guarded(() => users.requestPhone(country.country, number))))}
            onSubmit={async (code) => {
              await users.confirmPhone(code);
              setOpen(false);
              onChanged();
            }}
          />
        )}
      </Sheet>
    </Section>
  );
}

// ── Password ─────────────────────────────────────────────────────────────

function PasswordCard() {
  const [form, setForm] = useState({ current: "", next: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const problems = passwordProblems(form.next, form.confirm);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await auth.changePassword({ currentPassword: form.current, newPassword: form.next });
      setForm({ current: "", next: "", confirm: "" });
      Alert.alert("Password changed", r.otherSessionsRevoked ? `Other sessions were signed out (${r.otherSessionsRevoked}).` : "Use the new password next time you sign in.");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section icon={KeyRound} title="Password">
      <Field label="Current password" secureTextEntry autoComplete="current-password" textContentType="password" value={form.current} onChangeText={(current) => setForm({ ...form, current })} error={error} />
      <Field
        label="New password"
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        hint="10+ characters with upper and lower case, a number and a symbol."
        value={form.next}
        onChangeText={(next) => setForm({ ...form, next })}
        error={form.next ? problems.find((p) => p.field === "next")?.message : null}
      />
      <Field
        label="Confirm new password"
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        value={form.confirm}
        onChangeText={(confirm) => setForm({ ...form, confirm })}
        error={form.confirm ? problems.find((p) => p.field === "confirm")?.message : null}
      />
      <Button label="Change password" size="sm" block={false} disabled={!form.current || problems.length > 0} loading={busy} onPress={() => void save()} />
      <Txt v="caption" c="textTertiary">
        Other sessions are signed out. Your wallet keys stay on this phone and aren&apos;t affected.
      </Txt>
    </Section>
  );
}

// ── Delete account ─────────────────────────────────────────────────────────

function DeleteCard() {
  const { c } = useTheme();
  const leave = useLeaveAccount();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = () => {
    setPassword("");
    setSaved(false);
    setError(null);
    setOpen(true);
  };
  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await users.deleteAccount(password);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
      return;
    }
    await forgetPushToken();
    setOpen(false);
    leave();
    Alert.alert("Account deleted", "Your funds haven't moved.");
  };

  return (
    <Section icon={Trash2} title="Delete account">
      <Txt v="small" c="textSecondary">
        Closes your PAYZEN account for good and signs you out everywhere.
      </Txt>
      <Button label="Delete account…" variant="danger" size="sm" block={false} onPress={start} />
      <Sheet visible={open} onClose={() => !busy && setOpen(false)} title="Delete your account?" subtitle="This can't be undone.">
        <View style={{ gap: space.md }}>
          <Notice tone="warning" title="Save your recovery phrases first">
            Your funds don&apos;t move: PAYZEN never holds your keys. A new account can&apos;t open the wallets saved on this phone, so you&apos;ll need each recovery phrase to use them again.
          </Notice>
          <Button
            label="View recovery phrase"
            variant="ghost"
            size="sm"
            onPress={() => {
              setOpen(false);
              router.push("/security/backup");
            }}
          />
          <Txt v="small" c="textSecondary">
            You can&apos;t sign in to this account again, and your @username is released. Your personal details are erased after a waiting period; transaction and security records are kept.
          </Txt>
          <View style={styles.ack}>
            <Switch value={saved} onValueChange={setSaved} trackColor={{ true: c.accent, false: c.surfaceHigh }} thumbColor="#fff" accessibilityLabel="I have the recovery phrase of every wallet I want to keep" />
            <Txt v="small" style={{ flex: 1 }}>
              I have the recovery phrase of every wallet I want to keep.
            </Txt>
          </View>
          <Field label="Your password" secureTextEntry autoComplete="current-password" textContentType="password" maxLength={128} value={password} onChangeText={setPassword} error={error} />
          <Button label="Delete my account" variant="danger" loading={busy} disabled={!password || !saved} onPress={() => void remove()} />
        </View>
      </Sheet>
    </Section>
  );
}

const styles = StyleSheet.create({
  ack: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 48 },
  sectionHead: { flexDirection: "row", alignItems: "center", gap: space.sm },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  countryRow: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 48, paddingHorizontal: space.md, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md },
});
