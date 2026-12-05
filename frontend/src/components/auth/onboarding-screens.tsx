"use client";
import { RippleLink } from "@/components/ui/ripple-button";
import { RippleButton } from "@/components/ui/ripple-button";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, ArrowLeft, Check, Eye, EyeOff, Fingerprint, HardDrive, KeyRound, ScanFace, ShieldCheck, Sparkles, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Segmented } from "@/components/ui/primitives";
import { PayzenLogoReveal } from "@/components/brand/payzen-logo-reveal";
import { AuthHeading, OnboardingSteps } from "./auth-shell";
import { DEMO_WORDLIST, generateDemoPhrase, useOnboarding } from "@/lib/store/onboarding";
import { newId, useWallet } from "@/lib/store/wallet";
import { toast } from "@/lib/store/toast";
import { cn } from "@/lib/utils";
import { BACKEND_ENABLED, ApiError, errorMessage } from "@/lib/api/client";
import { walletsApi } from "@/lib/api/endpoints";
import { useLive } from "@/lib/live/session";
import { createPhrase, evmAddressForPhrase, isValidPhrase, normalisePhrase } from "@/lib/wallet/keys";
import { checkVaultPassword, encryptPhrase } from "@/lib/wallet/vault-crypto";
import { revealPhrase, storeVaultRecord } from "@/lib/wallet/vault-store";
import { wordlist as BIP39_WORDS } from "@scure/bip39/wordlists/english.js";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function OnboardingChoice() {
  const options = [
    { href: "/onboarding/create", icon: Wallet, title: "Create a new wallet", body: "Generate a fresh self-custody wallet on this device.", primary: true },
    { href: "/onboarding/import", icon: KeyRound, title: "Import an existing wallet", body: "Restore with a recovery phrase you already have." },
    { href: "#", icon: HardDrive, title: "Connect a hardware wallet", body: "Ledger and Trezor support is on the roadmap.", disabled: true },
  ];
  return (
    <>
      <AuthHeading eyebrow="Set up your wallet" title="How would you like to start?" sub="You can add more wallets any time in Settings." />
      <ul className="space-y-2.5">
        {options.map((o) => (
          <li key={o.title}>
            {o.disabled ? (
              <div className="flex items-center gap-4 rounded-[1.5rem] bg-mist p-4 opacity-60" aria-disabled>
                <span className="grid size-12 place-items-center rounded-2xl bg-card">
                  <o.icon className="size-5 text-ink-soft" />
                </span>
                <span className="flex-1">
                  <span className="block text-[15px] font-medium">{o.title}</span>
                  <span className="block text-[13px] text-ink-muted">{o.body}</span>
                </span>
                <span className="rounded-full bg-card px-2 py-0.5 text-[11px] font-medium text-ink-muted">Soon</span>
              </div>
            ) : (
              <RippleLink href={o.href} className={cn("group flex items-center gap-4 rounded-[1.5rem] p-4 transition-colors", o.primary ? "bg-obsidian text-paper" : "bg-mist hover:bg-mist-strong")}>
                <span className={cn("grid size-12 place-items-center rounded-2xl", o.primary ? "bg-white/10" : "bg-card")}>
                  <o.icon className={cn("size-5", o.primary ? "text-mint" : "text-ink")} />
                </span>
                <span className="flex-1">
                  <span className="block text-[15px] font-medium">{o.title}</span>
                  <span className={cn("block text-[13px]", o.primary ? "text-silver" : "text-ink-muted")}>{o.body}</span>
                </span>
              </RippleLink>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

export function CreateWalletScreen() {
  const router = useRouter();
  const setPhrase = useOnboarding((s) => s.setPhrase);
  const setImported = useOnboarding((s) => s.setImported);
  const walletName = useOnboarding((s) => s.walletName);
  const setWalletName = useOnboarding((s) => s.setWalletName);
  const [acks, setAcks] = useState([false, false, false]);
  const [loading, setLoading] = useState(false);
  const statements = [
    "PAYZEN can't recover my wallet. Only my recovery phrase can.",
    "Anyone with my recovery phrase can take my funds.",
    "PAYZEN will never ask me for my recovery phrase.",
  ];
  return (
    <>
      <OnboardingSteps current={0} live={BACKEND_ENABLED} />
      <AuthHeading title="Create your wallet" sub="Your wallet is generated on this device. Before we do, a few things to know about self-custody." />
      <Field label="Wallet name" htmlFor="wname">
        <Input id="wname" value={walletName} onChange={(e) => setWalletName(e.target.value)} maxLength={24} />
      </Field>
      <fieldset className="mt-5 space-y-2.5">
        <legend className="mb-2 text-[13px] font-medium text-ink-soft">I understand that…</legend>
        {statements.map((s, i) => (
          <label key={s} className={cn("flex cursor-pointer items-start gap-3 rounded-2xl p-3.5 text-[14px] ring-1 transition-colors", acks[i] ? "bg-card ring-emerald/40" : "bg-mist ring-transparent")}>
            <input type="checkbox" checked={acks[i]} onChange={(e) => setAcks(acks.map((a, j) => (j === i ? e.target.checked : a)))} className="mt-0.5 size-4 accent-emerald" />
            {s}
          </label>
        ))}
      </fieldset>
      <Button
        block
        className="mt-6"
        arrow
        loading={loading}
        disabled={!acks.every(Boolean) || !walletName.trim()}
        onClick={async () => {
          setLoading(true);
          if (BACKEND_ENABLED) {
            // Real BIP-39 phrase from this browser's CSPRNG. It stays in memory until it is encrypted.
            setPhrase(createPhrase().split(" "));
            setImported(false);
          } else {
            await wait(900);
            setPhrase(generateDemoPhrase());
          }
          router.push("/onboarding/backup");
        }}
      >
        Create wallet
      </Button>
    </>
  );
}

export function BackupScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const existingWalletId = params.get("wallet");
  const setPhrase = useOnboarding((s) => s.setPhrase);
  const phraseInMemory = useOnboarding((s) => s.phrase);
  // Backing up an existing (demo) wallet from Settings: generate a demo phrase on the fly.
  // Live mode reads the real phrase from the encrypted vault after the wallet password (see UnlockToReveal).
  useEffect(() => {
    if (!BACKEND_ENABLED && !phraseInMemory && existingWalletId) setPhrase(generateDemoPhrase());
  }, [phraseInMemory, existingWalletId, setPhrase]);
  const phrase = usePhraseGuardFor(existingWalletId);
  const [revealed, setRevealed] = useState(false);
  const [written, setWritten] = useState(false);

  if (!phrase && BACKEND_ENABLED && existingWalletId) return <UnlockToReveal walletId={existingWalletId} onPhrase={setPhrase} />;
  if (!phrase) return null;
  return (
    <>
      <OnboardingSteps current={1} live={BACKEND_ENABLED} />
      <AuthHeading title="Write down your recovery phrase" sub="These 12 words are the master key to your wallet. Write them on paper, in order, and keep them somewhere safe and offline." />
      <div className="relative overflow-hidden rounded-[1.5rem] bg-obsidian p-4">
        <ol className={cn("grid grid-cols-2 gap-2 transition-[filter] duration-500 sm:grid-cols-3", !revealed && "blur-md select-none")} aria-hidden={!revealed}>
          {phrase.map((w, i) => (
            <li key={i} className="flex items-center gap-2 rounded-xl bg-white/[0.07] px-3 py-2.5 font-mono text-[14px] text-paper">
              <span className="w-5 text-[11px] text-silver">{i + 1}</span>
              {w}
            </li>
          ))}
        </ol>
        {!revealed && (
          <div className="absolute inset-0 grid place-items-center">
            <Button variant="soft" leading={<Eye />} onClick={() => setRevealed(true)}>
              Reveal phrase
            </Button>
          </div>
        )}
      </div>
      {revealed && (
        <RippleButton type="button" onClick={() => setRevealed(false)} className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-soft">
          <EyeOff className="size-3.5" /> Hide
        </RippleButton>
      )}
      <div className="mt-4 flex gap-3 rounded-2xl bg-warning/10 p-3.5 text-[13px] text-ink-soft">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
        {BACKEND_ENABLED ? (
          <p>
            Don&apos;t screenshot, copy or store these words in email, chat or cloud notes. This is your <strong className="font-medium text-ink">real recovery phrase</strong>: anyone who sees it can take your funds, and PAYZEN can&apos;t recover it for you.
          </p>
        ) : (
          <p>Don&apos;t screenshot, copy or store these words in email, chat or cloud notes. This is a <strong className="font-medium text-ink">demo phrase</strong>, not a real wallet, and it&apos;s erased after verification.</p>
        )}
      </div>
      <label className="mt-4 flex items-start gap-3 text-[14px]">
        <input type="checkbox" checked={written} onChange={(e) => setWritten(e.target.checked)} className="mt-0.5 size-4 accent-emerald" disabled={!revealed} />
        I&apos;ve written down all 12 words in order.
      </label>
      <Button block className="mt-5" arrow disabled={!written} onClick={() => router.push(`/onboarding/verify${existingWalletId ? `?wallet=${existingWalletId}` : ""}`)}>
        Continue
      </Button>
    </>
  );
}

function usePhraseGuardFor(existingWalletId: string | null) {
  const router = useRouter();
  const phrase = useOnboarding((s) => s.phrase);
  useEffect(() => {
    if (!phrase && !existingWalletId) router.replace("/onboarding/create");
  }, [phrase, router, existingWalletId]);
  return phrase;
}

export function VerifyPhraseScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const existingWalletId = params.get("wallet");
  const phrase = usePhraseGuardFor(existingWalletId);
  const wipe = useOnboarding((s) => s.wipePhrase);
  const [saving, setSaving] = useState(false);
  const markBackedUp = useWallet((s) => s.markBackedUp);
  const phraseKey = phrase?.join(" ") ?? "";
  // Three positions to check, derived from the (random) phrase itself so they stay
  // stable across re-renders and change whenever a new phrase is generated.
  const positions = useMemo(() => {
    let h = 2166136261;
    for (let i = 0; i < phraseKey.length; i++) h = Math.imul(h ^ phraseKey.charCodeAt(i), 16777619) >>> 0;
    const picked: number[] = [];
    while (picked.length < 3) {
      h = Math.imul(h ^ (h >>> 13), 2654435761) >>> 0;
      const p = h % 12;
      if (!picked.includes(p)) picked.push(p);
    }
    return picked.sort((a, b) => a - b);
  }, [phraseKey]);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);

  const choicesFor = (pos: number) => {
    if (!phrase) return [];
    const correct = phrase[pos];
    const pool = BACKEND_ENABLED ? BIP39_WORDS.filter((_, i) => i % 97 === (pos * 13) % 97) : DEMO_WORDLIST;
    const decoys = pool.filter((w) => !phrase.includes(w)).slice(pos, pos + 3);
    return [correct, ...decoys].sort((a, b) => (a.charCodeAt(1) + pos) % 7 - (b.charCodeAt(1) + pos) % 7);
  };

  if (!phrase) return null;
  return (
    <>
      <OnboardingSteps current={2} live={BACKEND_ENABLED} />
      <AuthHeading title="Confirm your phrase" sub="Pick the correct word for each position to show you wrote it down." />
      <div className="space-y-4">
        {positions.map((pos) => (
          <fieldset key={pos}>
            <legend className="mb-2 text-[13px] font-medium text-ink-soft">Word #{pos + 1}</legend>
            <div className="grid grid-cols-2 gap-2">
              {choicesFor(pos).map((w) => (
                <RippleButton
                  key={w}
                  type="button"
                  aria-pressed={answers[pos] === w}
                  onClick={() => {
                    setAnswers({ ...answers, [pos]: w });
                    setError(null);
                  }}
                  className={cn("h-11 rounded-2xl font-mono text-[14px] ring-1 transition-colors", answers[pos] === w ? "bg-obsidian text-paper ring-obsidian" : "bg-card ring-ink/10 hover:bg-mist")}
                >
                  {w}
                </RippleButton>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-4 text-[13px] text-danger">
          {error}
        </p>
      )}
      <Button
        block
        className="mt-6"
        disabled={positions.some((p) => !answers[p])}
        loading={saving}
        onClick={async () => {
          const ok = positions.every((p) => answers[p] === phrase[p]);
          if (!ok) {
            setError("One or more words don't match. Check your written copy and try again.");
            return;
          }
          if (BACKEND_ENABLED) {
            if (!existingWalletId) return router.push("/onboarding/secure");
            setSaving(true);
            try {
              await walletsApi.update(existingWalletId, { backupConfirmed: true });
              wipe();
              await useLive.getState().sync(["wallets", "security"]);
              toast.success("Backup confirmed", "Keep your written phrase somewhere safe and offline.");
              router.push("/security?tab=recovery");
            } catch (e) {
              setSaving(false);
              setError(errorMessage(e));
            }
            return;
          }
          if (existingWalletId) {
            wipe(); // phrase leaves memory as soon as it's verified
            markBackedUp(existingWalletId);
            toast.success("Wallet backed up", "Keep your written phrase somewhere safe.");
            router.push("/security?tab=recovery");
          } else {
            // The PIN screen wipes the phrase on arrival (wiping here would trip the guard).
            router.push("/onboarding/pin");
          }
        }}
      >
        Verify phrase
      </Button>
      <Link href="/onboarding/backup" className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-soft">
        <ArrowLeft className="size-3.5" /> See the phrase again
      </Link>
    </>
  );
}

export function PinScreen() {
  const router = useRouter();
  const setPinSet = useOnboarding((s) => s.setPinSet);
  const wipePhrase = useOnboarding((s) => s.wipePhrase);
  // The recovery phrase is no longer needed once verified: remove it from memory.
  useEffect(() => {
    wipePhrase();
  }, [wipePhrase]);
  const [stage, setStage] = useState<"create" | "confirm">("create");
  const [first, setFirst] = useState("");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  const press = (k: string) => {
    setError(null);
    if (k === "⌫") return setValue((v) => v.slice(0, -1));
    if (value.length >= 6) return;
    const next = value + k;
    if (next.length < 6) return setValue(next);
    // Sixth digit: move on immediately so fast typists never lose digits.
    setValue("");
    if (stage === "create") {
      if (new Set(next).size === 1 || "0123456789".includes(next) || "9876543210".includes(next)) {
        setError("Avoid repeated or sequential digits.");
        return;
      }
      setFirst(next);
      setStage("confirm");
    } else if (next === first) {
      setPinSet(true);
      router.push("/onboarding/biometrics");
    } else {
      setError("PINs don't match. Start again.");
      setFirst("");
      setStage("create");
    }
  };


  return (
    <>
      <OnboardingSteps current={3} />
      <AuthHeading title={stage === "create" ? "Create a 6-digit PIN" : "Confirm your PIN"} sub="You'll use it to open PAYZEN and approve transactions on this device." />
      <div className="flex justify-center gap-3" aria-live="polite" aria-label={`${value.length} of 6 digits entered`}>
        {Array.from({ length: 6 }).map((_, i) => (
          <motion.span key={i} animate={{ scale: i < value.length ? 1.1 : 1 }} className={cn("size-3.5 rounded-full", i < value.length ? "bg-obsidian" : "bg-ink/15")} />
        ))}
      </div>
      <p className="mt-3 min-h-5 text-center text-[13px] text-danger" role="alert">
        {error}
      </p>
      <div className="mx-auto mt-4 grid max-w-[280px] grid-cols-3 gap-3">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"].map((k, i) =>
          k ? (
            <RippleButton key={i} type="button" onClick={() => press(k)} aria-label={k === "⌫" ? "Delete" : k} className="h-16 rounded-2xl bg-card text-[24px] font-medium ring-1 ring-ink/10 transition-transform active:scale-95 hover:bg-mist">
              {k}
            </RippleButton>
          ) : (
            <span key={i} />
          ),
        )}
      </div>
      <p className="mt-4 text-center text-[12px] text-ink-muted">Demo: the PIN isn&apos;t stored.</p>
    </>
  );
}

export function BiometricsScreen() {
  const router = useRouter();
  const setBio = useOnboarding((s) => s.setBiometrics);
  const [mode, setMode] = useState<"face" | "touch">("face");
  const [state, setState] = useState<"idle" | "scanning" | "done">("idle");
  return (
    <>
      <OnboardingSteps current={4} />
      <AuthHeading title="Unlock with biometrics" sub="Use Face ID, Touch ID or Windows Hello to open PAYZEN and approve payments. Your biometric data never leaves your device." />
      <div className="flex justify-center">
        <Segmented label="Biometric type" size="sm" value={mode} onChange={setMode} options={[{ value: "face", label: "Face" }, { value: "touch", label: "Fingerprint" }]} />
      </div>
      <div className="mx-auto mt-6 grid size-44 place-items-center rounded-[2.5rem] bg-obsidian">
        <motion.div animate={state === "scanning" ? { opacity: [0.4, 1, 0.4] } : { opacity: 1 }} transition={{ duration: 1.2, repeat: state === "scanning" ? Infinity : 0 }}>
          {state === "done" ? <Check className="size-16 text-emerald" strokeWidth={2.4} /> : mode === "face" ? <ScanFace className="size-16 text-mint" strokeWidth={1.4} /> : <Fingerprint className="size-16 text-mint" strokeWidth={1.4} />}
        </motion.div>
      </div>
      <p className="mt-4 text-center text-[13px] text-ink-muted" aria-live="polite">
        {state === "scanning" ? "Scanning… (simulated)" : state === "done" ? "Biometric unlock is ready." : "This is a presentation of the native prompt."}
      </p>
      <Button
        block
        className="mt-6"
        loading={state === "scanning"}
        onClick={async () => {
          if (state === "done") return router.push("/onboarding/done");
          setState("scanning");
          await wait(1600);
          setState("done");
          setBio(true);
        }}
      >
        {state === "done" ? "Continue" : `Enable ${mode === "face" ? "Face" : "fingerprint"} unlock`}
      </Button>
      <Button
        variant="ghost"
        block
        className="mt-2"
        onClick={() => {
          setBio(false);
          router.push("/onboarding/done");
        }}
      >
        Not now
      </Button>
    </>
  );
}

export function DoneScreen() {
  const router = useRouter();
  const addWallet = useWallet((s) => s.addWallet);
  const walletName = useOnboarding((s) => s.walletName);
  const reset = useOnboarding((s) => s.reset);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // Create the (demo, empty) wallet record exactly once.
    // Live mode registered the wallet on the Secure step.
    const created = BACKEND_ENABLED || sessionStorage.getItem("pz-onboarded");
    if (!created) {
      const bytes = new Uint8Array(20);
      crypto.getRandomValues(bytes);
      addWallet({ id: newId("w"), name: walletName, kind: "self-custody", address: `0x${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`, tone: "emerald", holdings: [], createdAt: new Date().toISOString(), backedUp: true });
      sessionStorage.setItem("pz-onboarded", "1");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="text-center">
      {/* Branded transition: the logo reveal marks the moment the wallet is ready */}
      <PayzenLogoReveal theme="auto" onComplete={() => setReady(true)} markClassName="h-40 sm:h-48" />
      <motion.div initial={{ opacity: 0, y: 12 }} animate={ready ? { opacity: 1, y: 0 } : {}} transition={{ type: "spring", stiffness: 320, damping: 40 }}>
        <h1 className="mt-8 text-[clamp(1.9rem,4vw,2.5rem)] font-medium tracking-display">Your wallet is ready.</h1>
        <p className="mt-2 text-[15px] text-ink-soft">“{walletName}” is set up and protected. Add funds whenever you&apos;re ready.</p>
        <ul className="mx-auto mt-6 max-w-xs space-y-2 text-left text-[14px]">
          {(BACKEND_ENABLED ? ["Recovery phrase backed up", "Keys encrypted in this browser", "Only your public address is on PAYZEN"] : ["Recovery phrase verified", "PIN created", "Transaction Copilot on"]).map((t) => (
            <li key={t} className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-emerald-deep" /> {t}
            </li>
          ))}
        </ul>
        <div className="mt-8 flex flex-col gap-2">
          <Button
            block
            arrow
            onClick={() => {
              reset();
              router.push("/dashboard");
            }}
          >
            Open my wallet
          </Button>
          <Button variant="secondary" block href="/receive" leading={<Sparkles />}>
            Add funds
          </Button>
        </div>
      </motion.div>
    </div>
  );
}

export function ImportWalletScreen() {
  const router = useRouter();
  const addWallet = useWallet((s) => s.addWallet);
  const setPhrase = useOnboarding((s) => s.setPhrase);
  const setImported = useOnboarding((s) => s.setImported);
  const setWalletName = useOnboarding((s) => s.setWalletName);
  const [length, setLength] = useState<"12" | "24">("12");
  const [words, setWords] = useState<string[]>(Array(24).fill(""));
  const [name, setName] = useState("Imported Wallet");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const n = Number(length);
  const filled = words.slice(0, n).filter((w) => w.trim()).length;

  const setWord = (i: number, v: string) => {
    const parts = v.trim().split(/\s+/);
    if (parts.length > 1) {
      const next = [...words];
      parts.slice(0, 24).forEach((p, j) => {
        if (i + j < 24) next[i + j] = p.toLowerCase();
      });
      if (parts.length >= 24) setLength("24");
      setWords(next);
      return;
    }
    const next = [...words];
    next[i] = v.toLowerCase().replace(/[^a-z]/g, "");
    setWords(next);
    setError(null);
  };

  return (
    <>
      <AuthHeading eyebrow="Restore" title="Import a wallet" sub="Enter your recovery phrase, word by word. You can paste the whole phrase into the first box." />
      <div className="mb-4 flex gap-3 rounded-2xl bg-danger/10 p-3.5 text-[13px] text-ink-soft">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-danger" />
        {BACKEND_ENABLED ? (
          <p>
            Your phrase is checked on this device and then encrypted here with a wallet password. <strong className="font-medium text-ink">It is never sent to PAYZEN.</strong> Only enter it on a device you trust.
          </p>
        ) : (
          <p>
            <strong className="font-medium text-ink">This is a demo.</strong> Never enter a real recovery phrase here. Inputs are checked for format only, never stored or sent, and cleared when you leave.
          </p>
        )}
      </div>
      <div className="mb-3 flex items-center justify-between">
        <Segmented label="Phrase length" size="sm" value={length} onChange={setLength} options={[{ value: "12", label: "12 words" }, { value: "24", label: "24 words" }]} />
        <span className="text-[12.5px] text-ink-muted">
          {filled}/{n}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {Array.from({ length: n }).map((_, i) => (
          <label key={i} className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[11px] text-ink-muted">{i + 1}</span>
            <span className="sr-only">Word {i + 1}</span>
            <input
              value={words[i]}
              onChange={(e) => setWord(i, e.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              type="password"
              className="h-11 w-full rounded-xl bg-card pl-8 pr-2 font-mono text-[13.5px] ring-1 ring-ink/10 outline-none focus:ring-2 focus:ring-emerald/55"
            />
          </label>
        ))}
      </div>
      <Field label="Wallet name" htmlFor="imp-name" className="mt-4">
        <Input id="imp-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={24} />
      </Field>
      {error && (
        <p role="alert" className="mt-3 text-[13px] text-danger">
          {error}
        </p>
      )}
      <Button
        block
        className="mt-5"
        loading={loading}
        disabled={filled < n}
        onClick={async () => {
          const list = words.slice(0, n);
          if (BACKEND_ENABLED) {
            const phrase = normalisePhrase(list.join(" "));
            if (!isValidPhrase(phrase)) return setError("That isn't a valid recovery phrase. Check each word and the order (the last word includes a checksum).");
            setWords(Array(24).fill("")); // clear the inputs; the phrase lives only in memory until it's encrypted
            setPhrase(phrase.split(" "));
            setImported(true);
            setWalletName(name.trim() || "Imported Wallet");
            return router.push("/onboarding/secure");
          }
          if (list.some((w) => w.length < 3)) return setError("Every word should have at least 3 letters. Check for typos.");
          setLoading(true);
          await wait(1200);
          setWords(Array(24).fill("")); // clear inputs from memory
          const bytes = new Uint8Array(20);
          crypto.getRandomValues(bytes);
          addWallet({ id: newId("w"), name, kind: "self-custody", address: `0x${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`, tone: "graphite", holdings: [], createdAt: new Date().toISOString(), backedUp: true });
          toast.success("Wallet imported (demo)", "No real wallet was restored. Balances start empty.");
          router.push("/onboarding/pin");
        }}
      >
        Import wallet
      </Button>
      <p className="mt-4 text-center text-[14px]">
        <Link href="/onboarding" className="font-semibold text-ink hover:underline">
          Back
        </Link>
      </p>
    </>
  );
}


/** Live mode: show an existing wallet's phrase for backup, after the wallet password. */
function UnlockToReveal({ walletId, onPhrase }: { walletId: string; onPhrase: (p: string[]) => void }) {
  const [pw, setPw] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  return (
    <>
      <AuthHeading title="Back up your recovery phrase" sub="Enter this wallet's password to show its recovery phrase. It's decrypted on this device only." />
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setLoading(true);
          setError(null);
          try {
            onPhrase(await revealPhrase(walletId, pw));
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setPw("");
            setLoading(false);
          }
        }}
      >
        <Field label="Wallet password" htmlFor="reveal-pw" error={error ?? undefined}>
          <Input id="reveal-pw" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
        </Field>
        <Button type="submit" block className="mt-5" loading={loading} disabled={!pw}>
          Show phrase
        </Button>
      </form>
    </>
  );
}

/**
 * Live mode, last step of create / import: protect the phrase with a wallet
 * password, register ONLY the public address with PAYZEN, store the
 * encrypted vault in this browser, then wipe the phrase from memory.
 */
export function SecureWalletScreen() {
  const router = useRouter();
  const phrase = useOnboarding((s) => s.phrase);
  const imported = useOnboarding((s) => s.imported);
  const walletName = useOnboarding((s) => s.walletName);
  const wipe = useOnboarding((s) => s.wipePhrase);
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!phrase) router.replace("/onboarding");
  }, [phrase, router]);
  if (!phrase) return null;

  const weak = pw ? checkVaultPassword(pw) : null;
  const mismatch = confirm && confirm !== pw ? "Passwords don't match." : null;

  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      const words = phrase.join(" ");
      const address = evmAddressForPhrase(words);
      // Encrypt first: a weak password or unsupported browser fails before anything is registered.
      const record = await encryptPhrase(words, pw, address);
      let walletId: string;
      try {
        const w = await walletsApi.create({ name: walletName.trim() || "My PAYZEN Wallet", kind: imported ? "SELF_CUSTODY_IMPORTED" : "SELF_CUSTODY_CREATED", backupConfirmed: !imported, accounts: [{ family: "EVM", address }] });
        walletId = w.id;
      } catch (e) {
        // Already registered on this account (restoring in a new browser): attach the keys to that wallet.
        if (!(e instanceof ApiError && e.code === "CONFLICT")) throw e;
        const existing = (await walletsApi.list()).find((w) => w.accounts.some((a) => a.address.toLowerCase() === address.toLowerCase()));
        if (!existing) throw e;
        walletId = existing.id;
      }
      await storeVaultRecord(walletId, record);
      wipe();
      setPw("");
      setConfirm("");
      await useLive.getState().sync(["wallets", "portfolio", "security"]);
      router.push("/onboarding/done");
    } catch (e) {
      setBusy(false);
      setError(e instanceof ApiError ? errorMessage(e) : (e as Error).message);
    }
  };

  return (
    <>
      <OnboardingSteps current={3} live />
      <AuthHeading
        title="Secure this wallet"
        sub="Choose a wallet password. It encrypts your recovery phrase in this browser and you'll type it to approve every transaction. PAYZEN never sees it and can't reset it."
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!weak && !mismatch && pw && confirm) void finish();
        }}
        className="space-y-4"
      >
        <Field label="Wallet password" htmlFor="vault-pw" hint={weak ?? "At least 10 characters, mixing letters, numbers or symbols."}>
          <Input id="vault-pw" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" aria-invalid={!!weak} />
        </Field>
        <Field label="Confirm password" htmlFor="vault-pw2" error={mismatch ?? undefined}>
          <Input id="vault-pw2" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" aria-invalid={!!mismatch} />
        </Field>
        <div className="flex gap-3 rounded-2xl bg-mist p-3.5 text-[13px] text-ink-soft">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-deep" />
          <p>If you forget this password, restore the wallet from your recovery phrase. Your account password and your wallet password are different on purpose.</p>
        </div>
        {error && (
          <p role="alert" className="text-[13px] text-danger">
            {error}
          </p>
        )}
        <Button type="submit" block arrow loading={busy} disabled={!pw || !confirm || !!weak || !!mismatch}>
          Encrypt and finish
        </Button>
      </form>
    </>
  );
}
