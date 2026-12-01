"use client";
import { RippleButton } from "@/components/ui/ripple-button";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUp, History, Info, MessageSquarePlus, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, RiskBadge } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { useCopilot } from "@/lib/store/copilot";
import { useWallet } from "@/lib/store/wallet";
import { explainTransaction, PROMPT_SUGGESTIONS, respond } from "@/lib/services/copilot";
import { formatFiat, timeAgo } from "@/lib/format";
import type { CopilotMessage, TxAnalysis } from "@/lib/types";
import { cn } from "@/lib/utils";

const mid = () => `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

function AnalysisCard({ a }: { a: TxAnalysis }) {
  return (
    <div className="mt-3 rounded-2xl bg-mist p-4 text-[13px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium text-ink">{a.title}</p>
        <RiskBadge risk={a.risk} />
      </div>
      <dl className="mt-3 grid gap-2 sm:grid-cols-2">
        {[
          ["What it does", a.action],
          ["Asset", a.asset],
          ["Who's involved", `${a.counterparty}${a.counterpartyVerified ? " ✓" : ""}`],
          ["Fee", a.feeUsd ? formatFiat(a.feeUsd, "USD", { decimals: a.feeUsd < 0.1 ? 4 : 2 }) : "None"],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-card p-2.5">
            <dt className="text-[11.5px] text-ink-muted">{k}</dt>
            <dd className="mt-0.5 font-medium text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-[12px] font-medium text-ink">Permissions</p>
      <ul className="mt-1 text-ink-soft">
        {a.permissions.map((p) => (
          <li key={p}>• {p}</li>
        ))}
      </ul>
      <p className="mt-2 text-[12px] font-medium text-ink">Risk notes</p>
      <ul className="mt-1 text-ink-soft">
        {a.riskReasons.map((r) => (
          <li key={r}>• {r}</li>
        ))}
      </ul>
      <p className="mt-3 rounded-xl bg-obsidian px-3 py-2 text-paper">
        <Sparkles className="mr-1.5 inline size-3.5 text-mint" />
        {a.recommendation}
      </p>
    </div>
  );
}

function Bubble({ m }: { m: CopilotMessage }) {
  const user = m.role === "user";
  return (
    <motion.li initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 320, damping: 30 }} className={cn("flex gap-3", user && "justify-end")}>
      {!user && (
        <span className="mt-1 grid size-8 shrink-0 place-items-center rounded-full bg-obsidian" aria-hidden>
          <Sparkles className="size-4 text-mint" />
        </span>
      )}
      <div className={cn("max-w-[85%] rounded-[1.4rem] px-4 py-3 text-[14.5px] leading-relaxed", user ? "rounded-br-md bg-obsidian text-paper" : "rounded-bl-md bg-card text-ink shadow-[var(--shadow-card)]")}>
        <p className="whitespace-pre-line">{m.content}</p>
        {m.analysis && <AnalysisCard a={m.analysis} />}
        <time suppressHydrationWarning className={cn("mt-1.5 block text-[11px]", user ? "text-silver" : "text-ink-muted")}>
          {timeAgo(m.createdAt)}
        </time>
      </div>
    </motion.li>
  );
}

export function CopilotView() {
  const params = useSearchParams();
  const wallets = useWallet((s) => s.wallets);
  const transactions = useWallet((s) => s.transactions);
  const approvals = useWallet((s) => s.approvals);
  const { conversations, activeId, start, select, append, remove, clearAll } = useCopilot();
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const listEnd = useRef<HTMLDivElement>(null);
  const handled = useRef(false);

  const active = conversations.find((c) => c.id === activeId) ?? null;

  useEffect(() => {
    let alive = true;
    Promise.resolve(useCopilot.persist.rehydrate()).then(() => alive && setHydrated(true));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    listEnd.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [active?.messages.length, thinking]);

  const ask = async (text: string) => {
    const q = text.trim();
    if (!q || thinking) return;
    const id = active?.id ?? start();
    append(id, { id: mid(), role: "user", content: q, createdAt: new Date().toISOString() });
    setInput("");
    setThinking(true);
    try {
      const reply = await respond(q, { wallets, transactions, approvals });
      append(id, { id: mid(), role: "assistant", content: reply.content, analysis: reply.analysis, createdAt: new Date().toISOString() });
    } finally {
      setThinking(false);
    }
  };

  // Deep links: ?q=… asks a question, ?tx=… explains a transaction.
  useEffect(() => {
    if (!hydrated || handled.current) return;
    const q = params.get("q");
    const txId = params.get("tx");
    if (!q && !txId) return;
    handled.current = true;
    const id = start();
    if (txId) {
      const tx = transactions.find((t) => t.id === txId);
      if (tx) {
        const a = explainTransaction(tx);
        append(id, { id: mid(), role: "user", content: "Explain this transaction", createdAt: new Date().toISOString() });
        append(id, { id: mid(), role: "assistant", content: a.summary, analysis: a, createdAt: new Date().toISOString() });
      }
    } else if (q) {
      // Deferred so the question is asked after this effect, not during it.
      setTimeout(() => void ask(q), 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void ask(input);
  };

  const history = (
    <div className="space-y-1.5">
      {conversations.length === 0 && <p className="px-2 py-6 text-center text-[13px] text-ink-muted">No conversations yet.</p>}
      {conversations.map((c) => (
        <div key={c.id} className={cn("group flex items-center gap-2 rounded-2xl px-3 py-2.5", c.id === activeId ? "bg-card shadow-sm" : "hover:bg-card/70")}>
          <RippleButton
            type="button"
            className="min-w-0 flex-1 text-left"
            onClick={() => {
              select(c.id);
              setHistoryOpen(false);
            }}
          >
            <span className="block truncate text-[13.5px] font-medium text-ink">{c.title}</span>
            <span className="text-[11.5px] text-ink-muted" suppressHydrationWarning>
              {c.messages.length} messages · {timeAgo(c.createdAt)}
            </span>
          </RippleButton>
          <RippleButton type="button" aria-label={`Delete conversation ${c.title}`} onClick={() => remove(c.id)} className="grid size-8 place-items-center rounded-full text-ink-muted opacity-60 hover:bg-mist hover:text-danger group-hover:opacity-100">
            <Trash2 className="size-3.5" />
          </RippleButton>
        </div>
      ))}
      {conversations.length > 0 && (
        <Button variant="ghost" size="sm" block onClick={clearAll}>
          Clear history
        </Button>
      )}
    </div>
  );

  return (
    <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
      <Card className="hidden h-[calc(100dvh-9rem)] flex-col p-3 lg:flex">
        <Button block leading={<MessageSquarePlus />} onClick={() => start()}>
          New conversation
        </Button>
        <p className="mb-2 mt-4 flex items-center gap-1.5 px-2 text-[12px] font-medium uppercase tracking-wide text-ink-muted">
          <History className="size-3.5" /> History
        </p>
        <div className="min-h-0 flex-1 overflow-y-auto">{history}</div>
      </Card>

      <Card className="flex h-[calc(100dvh-12rem)] min-h-[520px] flex-col overflow-hidden p-0 lg:h-[calc(100dvh-9rem)]">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-full bg-obsidian">
              <Sparkles className="size-4 text-mint" />
            </span>
            <div>
              <h1 className="text-[16px] font-medium tracking-snug">Transaction Copilot</h1>
              <p className="text-[12px] text-ink-muted">Plain-language answers about your wallet</p>
            </div>
          </div>
          <div className="flex gap-1.5 lg:hidden">
            <Button variant="soft" size="icon" aria-label="Conversation history" onClick={() => setHistoryOpen(true)}>
              <History />
            </Button>
            <Button variant="soft" size="icon" aria-label="New conversation" onClick={() => start()}>
              <MessageSquarePlus />
            </Button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6" aria-live="polite">
          {!active || active.messages.length === 0 ? (
            <div className="mx-auto flex max-w-xl flex-col items-center pt-6 text-center">
              <span className="pz-tile grid size-16 place-items-center rounded-3xl">
                <Sparkles className="size-7 text-mint" />
              </span>
              <h2 className="mt-5 text-[24px] font-medium tracking-heading">Understand every transaction before you approve it.</h2>
              <p className="mt-2 text-[14px] text-ink-soft">Ask about fees, approvals, transfers or your spending. Copilot reads your wallet activity and answers in plain language.</p>
              <div className="mt-6 grid w-full gap-2 sm:grid-cols-2">
                {PROMPT_SUGGESTIONS.map((p) => (
                  <RippleButton key={p} type="button" onClick={() => ask(p)} className="rounded-2xl bg-card px-4 py-3 text-left text-[13.5px] font-medium text-ink shadow-sm transition-colors hover:bg-white">
                    {p}
                  </RippleButton>
                ))}
              </div>
            </div>
          ) : (
            <ul className="mx-auto max-w-3xl space-y-4">
              {active.messages.map((m) => (
                <Bubble key={m.id} m={m} />
              ))}
              <AnimatePresence>
                {thinking && (
                  <motion.li initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-3" role="status">
                    <span className="grid size-8 place-items-center rounded-full bg-obsidian">
                      <Sparkles className="size-4 text-mint" />
                    </span>
                    <span className="flex gap-1 rounded-full bg-card px-4 py-3 shadow-sm" aria-label="Copilot is thinking">
                      {[0, 1, 2].map((i) => (
                        <motion.span key={i} className="size-1.5 rounded-full bg-ink/40" animate={{ opacity: [0.3, 1, 0.3] }} transition={{ duration: 1, repeat: Infinity, delay: i * 0.15 }} />
                      ))}
                    </span>
                  </motion.li>
                )}
              </AnimatePresence>
            </ul>
          )}
          <div ref={listEnd} />
        </div>

        <div className="border-t border-line bg-canvas/60 px-4 pb-4 pt-3 sm:px-5">
          {active && active.messages.length > 0 && (
            <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]">
              {PROMPT_SUGGESTIONS.slice(0, 4).map((p) => (
                <RippleButton key={p} type="button" onClick={() => ask(p)} disabled={thinking} className="shrink-0 rounded-full bg-card px-3 py-1.5 text-[12.5px] font-medium text-ink shadow-sm disabled:opacity-50">
                  {p}
                </RippleButton>
              ))}
            </div>
          )}
          <form onSubmit={submit} className="flex items-end gap-2">
            <label htmlFor="copilot-input" className="sr-only">
              Ask Copilot
            </label>
            <textarea
              id="copilot-input"
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void ask(input);
                }
              }}
              placeholder="Ask about a transaction, fee or approval…"
              className="max-h-36 min-h-12 flex-1 resize-none rounded-2xl bg-card px-4 py-3 text-[15px] ring-1 ring-ink/10 outline-none focus:ring-2 focus:ring-emerald/55"
            />
            <Button type="submit" size="icon" aria-label="Send question" disabled={!input.trim() || thinking}>
              <ArrowUp />
            </Button>
          </form>
          <p className="mt-2 flex items-start gap-1.5 text-[11.5px] text-ink-muted">
            <Info className="mt-0.5 size-3 shrink-0" /> In this demo build Copilot runs locally with rules over your sample wallet data. It isn&apos;t a hosted AI model, and nothing leaves your device.
          </p>
        </div>
      </Card>

      <Sheet open={historyOpen} onClose={() => setHistoryOpen(false)} title="Conversation history" size="sm">
        {history}
      </Sheet>
    </div>
  );
}
