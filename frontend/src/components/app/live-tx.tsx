"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Check, ExternalLink, KeyRound, Loader2, ShieldCheck, Sparkles, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, RiskBadge } from "@/components/ui/primitives";
import { ApiError, errorMessage, newIdempotencyKey } from "@/lib/api/client";
import { txApi } from "@/lib/api/endpoints";
import type { CopilotAnalysis, TransactionDto } from "@/lib/api/types";
import { IntentMismatchError, type SigningIntent } from "@/lib/wallet/intent";
import type { UnsignedEvmTx } from "@/lib/wallet/keys";
import { VaultError } from "@/lib/wallet/vault-crypto";
import { signEvmTransaction } from "@/lib/wallet/vault-store";
import { cn } from "@/lib/utils";

/** What to do next, per backend / vault error code. The message itself comes from the server or vault. */
export function explainError(err: unknown): { message: string; hint: string | null; code: string } {
  if (err instanceof VaultError) {
    const hint = err.code === "NO_VAULT" ? "Import this wallet with its recovery phrase to sign in this browser." : err.code === "WRONG_PASSWORD" ? "Use the wallet password you set for this wallet (not your account password)." : null;
    return { message: err.message, hint, code: err.code };
  }
  if (err instanceof IntentMismatchError) {
    return { message: err.message, hint: "Your wallet stayed locked. Go back and review again; if this keeps happening, don't sign and contact support.", code: "INTENT_MISMATCH" };
  }
  const code = err instanceof ApiError ? err.code : "UNKNOWN";
  const hints: Record<string, string> = {
    INSUFFICIENT_BALANCE: "Lower the amount, or receive more of this asset first.",
    INSUFFICIENT_FEE_BALANCE: "Keep some of the network's own coin (for example Sepolia ETH) to pay the fee. Testnet faucets give it out free.",
    INTENT_EXPIRED: "Reviews expire after a few minutes so fees stay accurate. Review the transaction again.",
    INTENT_CONSUMED: "This transaction was already submitted. Check Activity before sending again.",
    INVALID_ADDRESS: "Check the address is complete and for this network.",
    MAINNET_DISABLED: "Only testnets are enabled until PAYZEN passes its security audit.",
    UNSUPPORTED_NETWORK: "Choose one of the supported testnets.",
    SIGNED_TX_MISMATCH: "Nothing was broadcast. The signed transaction didn't match what you reviewed, so PAYZEN refused it.",
    SIGNED_TX_INVALID: "Nothing was broadcast. Review and sign again.",
    BROADCAST_REJECTED: "The network refused it, so no funds moved. Check the fee and balance, then try again.",
    RPC_UNAVAILABLE: "The network provider isn't responding. Try again in a minute.",
    NETWORK_ERROR: "Check your connection. If you already signed, check Activity before retrying.",
    PROVIDER_NOT_CONFIGURED: "Swaps need a provider key on the PAYZEN server. Nothing was quoted, so no rate is shown.",
    PROVIDER_UNAVAILABLE: "Swap providers rarely route on testnets. No quote was invented; try another pair or amount.",
    QUOTE_EXPIRED: "Quotes are short-lived. Get a fresh quote.",
  };
  return { message: errorMessage(err), hint: hints[code] ?? null, code };
}

export function ErrorNote({ err }: { err: unknown }) {
  if (!err) return null;
  const e = explainError(err);
  return (
    <div role="alert" className="rounded-2xl bg-danger/10 px-4 py-3 text-[13px]">
      <p className="font-medium text-danger">{e.message}</p>
      {e.hint && <p className="mt-0.5 text-ink-soft">{e.hint}</p>}
      {e.code === "NO_VAULT" && (
        <Link href="/onboarding/import" className="mt-1 inline-block font-medium text-ink underline-offset-4 hover:underline">
          Import wallet
        </Link>
      )}
    </div>
  );
}

/** Copilot's server-side analysis: verified facts and heuristics kept apart, never "safe". */
export function CopilotReview({ analysis }: { analysis: CopilotAnalysis }) {
  const verified = analysis.riskIndicators.filter((r) => r.basis === "verified");
  const heuristic = analysis.riskIndicators.filter((r) => r.basis === "heuristic");
  return (
    <section aria-label="Transaction Copilot" className="rounded-[1.75rem] bg-obsidian p-5 text-paper">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-1.5 text-[13.5px] font-medium">
          <Sparkles className="size-4 text-mint" /> Copilot: before you sign
        </span>
        <RiskBadge risk={analysis.riskSeverity ?? analysis.riskLevel} />
      </div>
      <p className="mt-2.5 text-[14.5px] leading-relaxed">{analysis.transactionSummary}</p>
      {[
        ["Checked on-chain or in your account", verified],
        ["Signals worth a look (not proof)", heuristic],
      ].map(([title, list]) =>
        (list as typeof verified).length ? (
          <div key={title as string} className="mt-3">
            <p className="text-[11.5px] font-medium uppercase tracking-eyebrow text-silver">{title as string}</p>
            <ul className="mt-1.5 space-y-1.5 text-[13px] text-paper/85">
              {(list as typeof verified).map((r, i) => (
                <li key={`${r.rule ?? r.code}-${i}`} className="flex gap-2">
                  <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", r.severity === "high" || r.severity === "critical" ? "bg-danger" : r.severity === "medium" ? "bg-warning" : "bg-emerald")} />
                  <span>
                    {r.severity === "critical" && <strong className="font-medium text-[#ff9b9b]">Critical: </strong>}
                    {r.message}
                    {r.recommendation && <span className="block text-[12px] text-silver">{r.recommendation}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null,
      )}
      {analysis.warnings.map((w) => (
        <p key={w} className="mt-3 rounded-xl bg-warning/20 px-3 py-2 text-[13px] text-[#ffd98a]">
          {w}
        </p>
      ))}
      {analysis.limitations.length > 0 && <p className="mt-3 text-[11.5px] text-silver">Limits: {analysis.limitations.join(" ")}</p>}
    </section>
  );
}

/**
 * The only place a live transaction is signed. Requires the wallet password
 * (explicit user action) and the user's own intent (what they typed and picked on
 * this screen); the backend-prepared transaction is signed unchanged, and only if it
 * matches that intent (lib/wallet/intent.ts),
 * submits with an idempotency key that is reused if the user retries the
 * same submission, and hands back the backend's transaction record.
 */
export function SignAndSubmit({
  walletId,
  intent,
  intentId,
  unsigned,
  expiresAt,
  label,
  disabled,
  onSubmitted,
}: {
  walletId: string;
  /** Built by the caller from the user's input, never from the prepared transaction. */
  intent: SigningIntent;
  intentId: string;
  unsigned: Record<string, unknown>;
  expiresAt: string;
  label: string;
  disabled?: boolean;
  onSubmitted: (tx: TransactionDto) => void;
}) {
  const [password, setPassword] = useState("");
  const [stage, setStage] = useState<"idle" | "signing" | "submitting">("idle");
  const [err, setErr] = useState<unknown>(null);
  const idem = useRef<{ intentId: string; key: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const secondsLeft = Math.max(0, Math.round((new Date(expiresAt).getTime() - now) / 1000));
  const expired = secondsLeft === 0;

  const go = async () => {
    setErr(null);
    if (unsigned.family !== "evm") return setErr(new VaultError("UNSUPPORTED", "Signing for this network isn't available in the web wallet yet."));
    if (!idem.current || idem.current.intentId !== intentId) idem.current = { intentId, key: newIdempotencyKey() };
    try {
      setStage("signing");
      const signed = await signEvmTransaction(walletId, password, unsigned as unknown as UnsignedEvmTx, intent.from, intent);
      setPassword("");
      setStage("submitting");
      const tx = await txApi.submit({ intentId, signedTransaction: signed }, idem.current.key);
      onSubmitted(tx);
    } catch (e) {
      setErr(e);
      setStage("idle");
    }
  };

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (password && !expired && !disabled) void go();
      }}
    >
      <Field label={<span className="flex items-center gap-1.5"><KeyRound className="size-4 text-ink-soft" /> Wallet password</span>} htmlFor="sign-pw" hint="Signs on this device only. PAYZEN receives the signed transaction, never your keys.">
        <Input id="sign-pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" disabled={stage !== "idle"} />
      </Field>
      <ErrorNote err={err} />
      <Button type="submit" block loading={stage !== "idle"} disabled={!password || expired || disabled}>
        {stage === "signing" ? "Signing on this device…" : stage === "submitting" ? "Verifying and broadcasting…" : expired ? "Review expired" : label}
      </Button>
      <p className="text-center text-[12px] text-ink-muted" aria-live="polite">
        {expired ? "This review expired so the fee stays accurate. Go back and review again." : `Review valid for ${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}`}
      </p>
    </form>
  );
}

/**
 * Tracks a submitted transaction until the chain confirms or rejects it.
 * Success is shown only for "confirmed" from the backend, never on submit.
 */
export function TxProgress({ initial, onFinal }: { initial: TransactionDto; onFinal?: (tx: TransactionDto) => void }) {
  const [tx, setTx] = useState(initial);
  const done = useRef(false);
  useEffect(() => {
    let alive = true;
    const final = (t: TransactionDto) => t.uiStatus === "confirmed" || t.uiStatus === "failed";
    if (final(initial)) {
      if (!done.current) {
        done.current = true;
        onFinal?.(initial);
      }
      return;
    }
    const poll = async () => {
      try {
        const t = await txApi.get(initial.id);
        if (!alive) return;
        setTx(t);
        if (final(t) && !done.current) {
          done.current = true;
          onFinal?.(t);
          return;
        }
      } catch {
        /* keep polling; the transaction keeps going on-chain regardless */
      }
      if (alive) timer = window.setTimeout(poll, 4000);
    };
    let timer = window.setTimeout(poll, 3000);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial.id]);

  const confirmed = tx.uiStatus === "confirmed";
  const failed = tx.uiStatus === "failed";
  const steps = [
    { label: "Signed on this device", done: true },
    { label: "Verified and broadcast by PAYZEN", done: true },
    { label: "Included in a block", done: tx.confirmations > 0 || confirmed },
    { label: `Confirmed (${Math.min(tx.confirmations, tx.requiredConfirmations)}/${tx.requiredConfirmations})`, done: confirmed },
  ];
  return (
    <div className="space-y-4">
      <ol className="space-y-2.5">
        {steps.map((s, i) => (
          <li key={s.label} className="flex items-center gap-3 text-[14px]">
            <span className={cn("grid size-6 shrink-0 place-items-center rounded-full", s.done ? "bg-emerald/15 text-emerald-deep" : failed && i >= 2 ? "bg-danger/10 text-danger" : "bg-mist text-ink-muted")}>
              {s.done ? <Check className="size-3.5" strokeWidth={2.6} /> : failed && i >= 2 ? <XCircle className="size-3.5" /> : <Loader2 className="size-3.5 animate-spin" />}
            </span>
            <span className={s.done ? "text-ink" : "text-ink-muted"}>{s.label}</span>
          </li>
        ))}
      </ol>
      {failed && (
        <p role="alert" className="rounded-2xl bg-danger/10 px-4 py-3 text-[13px] text-danger">
          {tx.failure?.reason ?? "The network didn't accept this transaction."} No funds left your wallet unless the network shows otherwise.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-mist px-4 py-3 text-[12.5px]">
        <span className="font-mono text-ink-soft">{tx.hash.slice(0, 12)}…{tx.hash.slice(-8)}</span>
        {tx.explorerUrl && (
          <a href={tx.explorerUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-ink hover:underline">
            View on explorer <ExternalLink className="size-3.5" />
          </a>
        )}
      </div>
      {!confirmed && !failed && (
        <p className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
          <ShieldCheck className="size-3.5 text-emerald-deep" /> You can leave this screen. PAYZEN keeps tracking it and notifies you when it confirms.
        </p>
      )}
    </div>
  );
}
