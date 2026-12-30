"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion, useReducedMotionConfig } from "framer-motion";
import { ArrowUp, Info, MessageSquarePlus, ShieldAlert, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/primitives";
import { BACKEND_ENABLED, errorMessage } from "@/lib/api/client";
import { assistantApi, type AssistantConversationSummary, type AssistantMessage, type AssistantStatus } from "@/lib/api/assistant";
import { timeAgo } from "@/lib/format";
import { toast } from "@/lib/store/toast";
import { cn } from "@/lib/utils";

const REMOVED: Record<string, string> = {
  recovery_phrase: "a recovery phrase",
  private_key: "a private key",
  one_time_code: "a one-time code",
  password: "a password",
};
const SUGGESTIONS = ["What is a gas fee and why does it change?", "How do token approvals work?", "Explain the split of my holdings", "How do I keep my recovery phrase safe?"];

function Bubble({ m, reduce }: { m: AssistantMessage; reduce: boolean | null }) {
  const user = m.role === "user";
  return (
    <motion.li initial={reduce ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 320, damping: 30 }} className={cn("flex gap-3", user && "justify-end")}>
      {!user && (
        <span className={cn("mt-1 grid size-8 shrink-0 place-items-center rounded-full", m.role === "notice" ? "bg-mist" : "bg-obsidian")} aria-hidden>
          {m.role === "notice" ? <Info className="size-4 text-ink-muted" /> : <Sparkles className="size-4 text-mint" />}
        </span>
      )}
      <div className={cn("max-w-[85%] rounded-[1.4rem] px-4 py-3 text-[14.5px] leading-relaxed", user ? "rounded-br-md bg-obsidian text-paper" : m.role === "notice" ? "rounded-bl-md bg-mist text-ink-soft" : "rounded-bl-md bg-card text-ink shadow-[var(--shadow-card)]")}>
        <p className="whitespace-pre-line">{m.content}</p>
        {user && m.removed.length > 0 && (
          <p className="mt-2 flex items-start gap-1.5 text-[12px] text-mint">
            <ShieldAlert className="mt-0.5 size-3.5 shrink-0" /> Removed {m.removed.map((r) => REMOVED[r] ?? r).join(", ")} before sending. Never share these with anyone, PAYZEN included.
          </p>
        )}
        <span className={cn("mt-1.5 block text-[11px]", user ? "text-silver" : "text-ink-muted")}>
          {m.role === "assistant" ? `AI answer${m.model ? ` · ${m.model}` : ""} · ` : m.role === "notice" ? "PAYZEN · " : ""}
          <time suppressHydrationWarning>{timeAgo(m.createdAt)}</time>
        </span>
      </div>
    </motion.li>
  );
}

export function AssistantView() {
  const reduce = useReducedMotionConfig();
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [list, setList] = useState<AssistantConversationSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [input, setInput] = useState("");
  const [share, setShare] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!BACKEND_ENABLED) return;
    let live = true;
    void Promise.all([assistantApi.status(), assistantApi.conversations()]).then(
      ([s, c]) => {
        if (!live) return;
        setStatus(s);
        setList(c);
      },
      (err: unknown) => live && setError(errorMessage(err, "Couldn't reach the assistant.")),
    );
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "end" });
  }, [messages, thinking, reduce]);

  const open = async (id: string) => {
    try {
      const c = await assistantApi.conversation(id);
      setActiveId(c.id);
      setMessages(c.messages);
      setError(null);
    } catch (err) {
      toast.danger("Couldn't open the conversation", errorMessage(err));
    }
  };

  const ask = async (text: string) => {
    const content = text.trim();
    if (!content || thinking) return;
    setThinking(true);
    setError(null);
    setInput("");
    try {
      const r = await assistantApi.ask({ conversationId: activeId ?? undefined, content, shareAccountData: share });
      setActiveId(r.conversationId);
      setMessages((m) => [...m, r.question, r.answer]);
      setStatus((s) => (s ? { ...s, usedToday: s.usedToday + 1 } : s));
      if (!activeId) setList(await assistantApi.conversations());
    } catch (err) {
      setInput(content);
      setError(errorMessage(err, "The assistant isn't available right now."));
    } finally {
      setThinking(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void ask(input);
  };

  const remove = async (id: string) => {
    try {
      await assistantApi.remove(id);
      setList((l) => l.filter((c) => c.id !== id));
      if (id === activeId) {
        setActiveId(null);
        setMessages([]);
      }
    } catch (err) {
      toast.danger("Couldn't delete", errorMessage(err));
    }
  };

  if (!BACKEND_ENABLED)
    return <EmptyState title="PAYZEN AI needs an account" body="The assistant runs on the PAYZEN server with a hosted AI provider, so it isn't part of the offline demo. Nothing here is simulated." />;

  const unavailable = status && !status.available;
  const limitReached = status ? status.usedToday >= status.dailyLimit : false;

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      <Card tone="white" className="hidden p-3 lg:block">
        <Button block variant="soft" leading={<MessageSquarePlus />} onClick={() => { setActiveId(null); setMessages([]); }}>
          New conversation
        </Button>
        <ul className="mt-3 space-y-1">
          {list.map((c) => (
            <li key={c.id} className="group flex items-center gap-1">
              <button type="button" onClick={() => void open(c.id)} className={cn("min-w-0 flex-1 truncate rounded-xl px-3 py-2 text-left text-[13.5px]", c.id === activeId ? "bg-mist font-medium text-ink" : "text-ink-soft hover:bg-mist/60")}>
                {c.title}
              </button>
              <Button size="icon" variant="ghost" aria-label={`Delete ${c.title}`} onClick={() => void remove(c.id)}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
        {status && <p className="mt-3 px-2 text-[11.5px] text-ink-muted">Conversations are kept for {status.historyDays} days, then deleted.</p>}
      </Card>

      <Card tone="white" className="flex min-h-[70vh] flex-col overflow-hidden p-0">
        <div className="flex items-center gap-3 border-b border-line px-5 py-4">
          <span className="grid size-9 place-items-center rounded-2xl bg-obsidian" aria-hidden>
            <Sparkles className="size-4 text-mint" />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="text-[16px] font-medium">PAYZEN AI</h1>
            <p className="text-[12px] text-ink-muted">{status?.available ? `Answers by ${status.model} · ${Math.max(0, status.dailyLimit - status.usedToday)} questions left today` : "Explains crypto and your account in plain language"}</p>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6" aria-live="polite">
          {unavailable ? (
            <EmptyState title="The assistant isn't set up on this server" body="An administrator needs to connect an AI provider. PAYZEN doesn't show stand-in answers." />
          ) : messages.length === 0 ? (
            <div className="mx-auto flex max-w-xl flex-col items-center pt-6 text-center">
              <h2 className="text-[22px] font-medium tracking-heading">Ask anything about crypto or your PAYZEN account.</h2>
              <p className="mt-2 text-[14px] text-ink-soft">It explains; it can&apos;t move funds or change settings, and it isn&apos;t financial advice.</p>
              <div className="mt-6 grid w-full gap-2 sm:grid-cols-2">
                {SUGGESTIONS.map((p) => (
                  <button key={p} type="button" onClick={() => void ask(p)} disabled={!status?.available || thinking} className="rounded-2xl bg-mist px-4 py-3 text-left text-[13.5px] font-medium text-ink transition-colors hover:bg-mist-strong disabled:opacity-50">
                    {p}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <ul className="mx-auto max-w-3xl space-y-4">
              {messages.map((m) => (
                <Bubble key={m.id} m={m} reduce={reduce} />
              ))}
              <AnimatePresence>
                {thinking && (
                  <motion.li initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-3" role="status" aria-label="The assistant is answering">
                    <span className="grid size-8 place-items-center rounded-full bg-obsidian">
                      <Sparkles className="size-4 text-mint" />
                    </span>
                    <span className="flex gap-1 rounded-full bg-card px-4 py-3 shadow-sm">
                      {[0, 1, 2].map((i) => (
                        <motion.span key={i} className="size-1.5 rounded-full bg-ink/40" animate={reduce ? undefined : { opacity: [0.3, 1, 0.3] }} transition={{ duration: 1, repeat: Infinity, delay: i * 0.15 }} />
                      ))}
                    </span>
                  </motion.li>
                )}
              </AnimatePresence>
            </ul>
          )}
          <div ref={end} />
        </div>

        <div className="border-t border-line bg-canvas/60 px-4 pb-4 pt-3 sm:px-5">
          {error && <p className="mb-2 text-[13px] text-danger" role="alert">{error}</p>}
          <form onSubmit={submit} className="flex items-end gap-2">
            <label htmlFor="assistant-input" className="sr-only">
              Ask PAYZEN AI
            </label>
            <textarea
              id="assistant-input"
              rows={1}
              maxLength={2000}
              value={input}
              disabled={!status?.available || limitReached}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void ask(input);
                }
              }}
              placeholder={limitReached ? "Today's question limit is reached" : "Ask a question…"}
              className="max-h-36 min-h-12 flex-1 resize-none rounded-2xl bg-card px-4 py-3 text-[15px] ring-1 ring-ink/10 outline-none focus:ring-2 focus:ring-emerald/55 disabled:opacity-60"
            />
            <Button type="submit" size="icon" aria-label="Send question" disabled={!input.trim() || thinking || !status?.available || limitReached}>
              <ArrowUp />
            </Button>
          </form>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-ink-muted">
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} className="size-4 accent-emerald" />
              Share my holdings summary with this question (no addresses or keys)
            </label>
            <span className="flex items-center gap-1.5">
              <Info className="size-3" /> AI answers can be wrong. Not financial advice. Never type a recovery phrase or code.
            </span>
          </div>
        </div>
      </Card>
    </div>
  );
}
