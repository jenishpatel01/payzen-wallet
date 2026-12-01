"use client";
import { RippleButton } from "@/components/ui/ripple-button";

import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import {
  AtSign,
  CalendarClock,
  Check,
  Copy,
  Info,
  Link2,
  Loader2,
  Pause,
  Play,
  Plus,
  Receipt,
  Repeat,
  Send,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, Card, CardHeader, EmptyState, Field, Input, Pill, Segmented, Select } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { TokenAmount } from "@/components/ui/amount";
import { PayzenMark } from "@/components/brand/payzen-mark";
import { TxRow } from "@/components/app/tx-row";
import { ReceiptSheet } from "@/components/app/receipt";
import { newId, useWallet } from "@/lib/store/wallet";
import { toast } from "@/lib/store/toast";
import { CONTACTS } from "@/lib/data/account";
import { ProfileAvatar } from "@/components/app/profile-editor";
import { useProfile } from "@/lib/store/profile";
import { getNetwork, NETWORK_LIST } from "@/lib/data/catalog";
import { copyToClipboard } from "@/lib/utils";
import { formatDate, shortAddress, timeAgo } from "@/lib/format";
import type { NetworkId, RecurringPayment, Transaction } from "@/lib/types";
import { cn } from "@/lib/utils";

type Tab = "identity" | "requests" | "links" | "recipients" | "history" | "recurring";
const TABS: { value: Tab; label: string }[] = [
  { value: "identity", label: "Identity" },
  { value: "requests", label: "Requests" },
  { value: "links", label: "Links" },
  { value: "recipients", label: "Recipients" },
  { value: "history", label: "History" },
  { value: "recurring", label: "Recurring" },
];

const TAKEN = new Set(["payzen", "admin", "support", "riya", "kabir", "mira", "studio9", "devp", "wallet"]);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function Identity() {
  const username = useWallet((s) => s.username);
  const setUsername = useWallet((s) => s.setUsername);
  const profileName = useProfile((s) => s.name);
  const wallets = useWallet((s) => s.wallets);
  const [draft, setDraft] = useState(username);
  const [state, setState] = useState<"idle" | "checking" | "available" | "taken" | "invalid">("idle");
  const valid = /^[a-z0-9][a-z0-9._]{2,19}$/.test(draft);

  const check = async () => {
    if (!valid) return setState("invalid");
    setState("checking");
    await wait(600);
    setState(draft === username ? "available" : TAKEN.has(draft) ? "taken" : "available");
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
      <Card tone="dark" className="pz-dots relative overflow-hidden p-6">
        <div aria-hidden className="absolute -right-16 -top-16 size-64 rounded-full bg-emerald/15 blur-3xl" />
        <div className="relative flex items-start justify-between">
          <PayzenMark theme="dark" className="size-9" />
          <Pill tone="neutral" className="!bg-white/10 !text-paper">Verified identity</Pill>
        </div>
        <p className="relative mt-10 text-[13px] text-silver">PAYZEN identity</p>
        <p className="relative text-[clamp(2rem,4vw,2.75rem)] font-medium tracking-display">@{username}</p>
        <p className="relative flex items-center gap-2 text-[14px] text-silver">
          <ProfileAvatar size={22} className="ring-1 ring-white/20" /> {profileName}
        </p>
        <div className="relative mt-6 flex items-end justify-between gap-4">
          <div className="space-y-1 text-[12px] text-silver">
            {wallets.slice(0, 2).map((w) => (
              <p key={w.id}>
                {w.name}: <span className="font-mono text-paper/80">{shortAddress(w.address)}</span>
              </p>
            ))}
          </div>
          <div className="rounded-2xl bg-white p-2.5">
            <QRCodeSVG value={`payzen:@${username}`} size={92} fgColor="#101313" marginSize={0} title={`QR for @${username}`} />
          </div>
        </div>
      </Card>
      <Card className="p-5">
        <CardHeader title="Your @username" subtitle="People pay you by name instead of a long address." />
        <form
          className="mt-4 space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (state !== "available") return check();
            setUsername(draft);
            toast.success(`You're @${draft}`, "Your payment identity is updated.");
          }}
        >
          <Field
            label="Username"
            htmlFor="handle"
            hint="3–20 characters: lowercase letters, numbers, dots and underscores."
            error={state === "taken" ? `@${draft} is taken. Try another.` : state === "invalid" ? "Use 3–20 lowercase letters, numbers, dots or underscores." : undefined}
          >
            <div className="relative">
              <AtSign className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
              <Input
                id="handle"
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value.toLowerCase().replace(/\s/g, ""));
                  setState("idle");
                }}
                className="pl-10"
                aria-invalid={state === "taken" || state === "invalid"}
                autoComplete="off"
              />
              {state === "checking" && <Loader2 className="absolute right-4 top-1/2 size-4 -translate-y-1/2 animate-spin text-ink-muted" />}
              {state === "available" && <Check className="absolute right-4 top-1/2 size-4 -translate-y-1/2 text-emerald-deep" />}
            </div>
          </Field>
          {state === "available" && draft !== username && <p className="text-[13px] text-emerald-deep">@{draft} is available.</p>}
          <div className="flex gap-2">
            <Button type="button" variant="soft" onClick={check} disabled={!draft}>
              Check availability
            </Button>
            <Button type="submit" disabled={state !== "available" || draft === username}>
              Claim @{draft || "username"}
            </Button>
          </div>
        </form>
        <ul className="mt-5 space-y-1.5 text-[13px] text-ink-soft">
          <li>• Works across every supported network. Senders pick the network, PAYZEN routes to the right address.</li>
          <li>• Your addresses stay yours. The identity is only a pointer to them.</li>
        </ul>
      </Card>
    </div>
  );
}

function Requests() {
  const router = useRouter();
  const requests = useWallet((s) => s.paymentRequests);
  const update = useWallet((s) => s.updatePaymentRequest);
  const add = useWallet((s) => s.addPaymentRequest);
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("@riya");
  const [amount, setAmount] = useState("");
  const [symbol, setSymbol] = useState("USDC");
  const [note, setNote] = useState("");
  const incoming = requests.filter((r) => r.direction === "incoming");
  const outgoing = requests.filter((r) => r.direction === "outgoing");
  const tone = { open: "warning", paid: "emerald", expired: "neutral", declined: "danger" } as const;

  const row = (r: (typeof requests)[number]) => (
    <li key={r.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-card p-3.5 shadow-sm">
      <Avatar initials={r.from.replace("@", "").slice(0, 2).toUpperCase()} size={38} />
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-medium">
          {r.direction === "incoming" ? `${r.from} requests` : `You requested from ${r.from}`} <TokenAmount amount={r.amount} symbol={r.symbol} />
        </p>
        <p className="text-[12.5px] text-ink-muted" suppressHydrationWarning>
          “{r.note}” · {timeAgo(r.createdAt)}
        </p>
      </div>
      <Pill tone={tone[r.status]} className="capitalize">{r.status}</Pill>
      {r.status === "open" && r.direction === "incoming" && (
        <div className="flex gap-1.5">
          <Button size="sm" leading={<Send />} onClick={() => router.push(`/send?to=${encodeURIComponent(r.from)}&amount=${r.amount}&asset=${r.symbol}&request=${r.id}`)}>
            Pay
          </Button>
          <Button size="sm" variant="ghost" onClick={() => { update(r.id, { status: "declined" }); toast.info("Request declined"); }}>
            Decline
          </Button>
        </div>
      )}
      {r.status === "open" && r.direction === "outgoing" && (
        <Button size="sm" variant="ghost" leading={<X />} onClick={() => { update(r.id, { status: "declined" }); toast.info("Request cancelled"); }}>
          Cancel
        </Button>
      )}
    </li>
  );

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button leading={<Plus />} onClick={() => setOpen(true)}>
          New request
        </Button>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <CardHeader title="Incoming" subtitle="People asking you to pay" />
          <ul className="mt-3 space-y-2">{incoming.length ? incoming.map(row) : <li className="py-6 text-center text-[13px] text-ink-muted">No incoming requests.</li>}</ul>
        </Card>
        <Card className="p-4">
          <CardHeader title="Outgoing" subtitle="Requests you've sent" />
          <ul className="mt-3 space-y-2">{outgoing.length ? outgoing.map(row) : <li className="py-6 text-center text-[13px] text-ink-muted">No outgoing requests.</li>}</ul>
        </Card>
      </div>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Request a payment"
        footer={
          <Button
            block
            disabled={!(Number(amount) > 0) || !from}
            onClick={() => {
              add({ id: newId("pr"), from, amount: Number(amount), symbol, note: note || "Payment request", status: "open", createdAt: new Date().toISOString(), direction: "outgoing" });
              toast.success("Request sent", `${amount} ${symbol} from ${from}`);
              setOpen(false);
              setAmount("");
              setNote("");
            }}
          >
            Send request
          </Button>
        }
      >
        <div className="space-y-3">
          <Field label="From" htmlFor="req-from">
            <Select id="req-from" value={from} onChange={(e) => setFrom(e.target.value)}>
              {CONTACTS.filter((c) => c.handle).map((c) => (
                <option key={c.id} value={`@${c.handle}`}>
                  {c.name} (@{c.handle})
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-[1fr_120px] gap-2">
            <Field label="Amount" htmlFor="req-amount">
              <Input id="req-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0.00" />
            </Field>
            <Field label="Asset" htmlFor="req-asset">
              <Select id="req-asset" value={symbol} onChange={(e) => setSymbol(e.target.value)}>
                {["USDC", "USDT", "ETH", "SOL"].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="What's it for?" htmlFor="req-note">
            <Input id="req-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Concert tickets" maxLength={60} />
          </Field>
        </div>
      </Sheet>
    </div>
  );
}

function Links() {
  const links = useWallet((s) => s.paymentLinks);
  const add = useWallet((s) => s.addPaymentLink);
  const toggle = useWallet((s) => s.togglePaymentLink);
  const username = useWallet((s) => s.username);
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const create = () => {
    const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "pay";
    add({ id: newId("l"), label: label || "Payment link", amount: Number(amount) || undefined, symbol: "USDC", url: `pay.payzen.demo/${username}/${slug}`, uses: 0, createdAt: new Date().toISOString(), active: true });
    toast.success("Payment link created");
    setLabel("");
    setAmount("");
  };
  return (
    <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
      <Card className="p-5">
        <CardHeader title="Create a link" subtitle="Anyone with the link can pay you" />
        <div className="mt-4 space-y-3">
          <Field label="Label" htmlFor="link-label">
            <Input id="link-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Invoice #0043" />
          </Field>
          <Field label="Fixed amount in USDC (optional)" htmlFor="link-amt" hint="Leave empty to let the payer choose.">
            <Input id="link-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="Any amount" />
          </Field>
          <Button block leading={<Link2 />} onClick={create}>
            Create link
          </Button>
        </div>
      </Card>
      <Card className="p-4">
        <CardHeader title="Your links" />
        <ul className="mt-3 space-y-2">
          {links.map((l) => (
            <li key={l.id} className={cn("flex flex-wrap items-center gap-3 rounded-2xl bg-card p-3.5 shadow-sm", !l.active && "opacity-60")}>
              <span className="pz-tile grid size-10 place-items-center rounded-xl">
                <Link2 className="size-4 text-mint" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-medium">
                  {l.label} {l.amount ? <span className="text-ink-muted">· <TokenAmount amount={l.amount} symbol={l.symbol} /></span> : <span className="text-ink-muted">· any amount</span>}
                </p>
                <p className="truncate font-mono text-[12px] text-ink-muted">{l.url}</p>
              </div>
              <Pill tone="neutral">{l.uses} uses</Pill>
              <Button size="sm" variant="soft" leading={<Copy />} onClick={async () => (await copyToClipboard(`https://${l.url}`)) && toast.success("Link copied")}>
                Copy
              </Button>
              <Button size="sm" variant="ghost" onClick={() => toggle(l.id)}>
                {l.active ? "Disable" : "Enable"}
              </Button>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function Recipients() {
  const router = useRouter();
  const contacts = useWallet((s) => s.contacts);
  const addContact = useWallet((s) => s.addContact);
  const toggleFav = useWallet((s) => s.toggleFavorite);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [network, setNetwork] = useState<NetworkId>("base");
  const sorted = [...contacts].sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite));
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button leading={<UserPlus />} variant="secondary" onClick={() => setOpen(true)}>
          Add recipient
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {sorted.map((c) => (
          <Card key={c.id} tone="white" className="p-4">
            <div className="flex items-start gap-3">
              <Avatar initials={c.initials} tone={c.tone} size={44} />
              <div className="min-w-0 flex-1">
                <p className="text-[14.5px] font-medium">{c.name}</p>
                <p className="truncate text-[12.5px] text-ink-muted">{c.handle ? `@${c.handle}` : shortAddress(c.address)} · {getNetwork(c.network).name}</p>
                {c.lastPaidAt && <p className="text-[12px] text-ink-muted" suppressHydrationWarning>Last paid {timeAgo(c.lastPaidAt)}</p>}
              </div>
              <RippleButton type="button" onClick={() => toggleFav(c.id)} aria-pressed={!!c.favorite} aria-label={c.favorite ? `Unfavourite ${c.name}` : `Favourite ${c.name}`} className="text-[18px] leading-none text-warning">
                {c.favorite ? "★" : "☆"}
              </RippleButton>
            </div>
            <Button size="sm" className="mt-3" leading={<Send />} onClick={() => router.push(`/send?to=${encodeURIComponent(c.handle ? `@${c.handle}` : c.address)}`)}>
              Pay
            </Button>
          </Card>
        ))}
      </div>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Add a recipient"
        footer={
          <Button
            block
            disabled={!name || address.length < 20}
            onClick={() => {
              addContact({ id: newId("c"), name, address, network, initials: name.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase(), tone: "#8ff0c9" });
              toast.success(`${name} added`);
              setOpen(false);
              setName("");
              setAddress("");
            }}
          >
            Save recipient
          </Button>
        }
      >
        <div className="space-y-3">
          <Field label="Name" htmlFor="rc-name">
            <Input id="rc-name" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Address" htmlFor="rc-addr" hint="Double-check every character. Saved contacts help Copilot spot look-alike addresses.">
            <Input id="rc-addr" value={address} onChange={(e) => setAddress(e.target.value.trim())} className="font-mono text-[13px]" />
          </Field>
          <Field label="Network" htmlFor="rc-net">
            <Select id="rc-net" value={network} onChange={(e) => setNetwork(e.target.value as NetworkId)}>
              {NETWORK_LIST.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Sheet>
    </div>
  );
}

function History() {
  const transactions = useWallet((s) => s.transactions);
  const [receipt, setReceipt] = useState<Transaction | null>(null);
  const payments = transactions.filter((t) => (t.direction === "in" || t.direction === "out") && ["Payments", "Transfers", "Subscriptions", "Shopping", "Payroll"].includes(t.category ?? ""));
  return (
    <Card className="p-2 sm:p-3">
      {payments.length === 0 ? (
        <EmptyState icon={Receipt} title="No payments yet" />
      ) : (
        payments.map((t) => (
          <div key={t.id} className="flex items-center gap-1">
            <div className="min-w-0 flex-1">
              <TxRow tx={t} />
            </div>
            {t.status === "confirmed" && (
              <Button size="icon" variant="ghost" aria-label="View receipt" onClick={() => setReceipt(t)}>
                <Receipt />
              </Button>
            )}
          </div>
        ))
      )}
      <ReceiptSheet tx={receipt} onClose={() => setReceipt(null)} />
    </Card>
  );
}

function RecurringTab() {
  const recurring = useWallet((s) => s.recurring);
  const add = useWallet((s) => s.addRecurring);
  const update = useWallet((s) => s.updateRecurring);
  const remove = useWallet((s) => s.removeRecurring);
  const [open, setOpen] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState<RecurringPayment | null>(null);
  const [draft, setDraft] = useState({ label: "", recipient: "@riya", amount: "", symbol: "USDC", network: "base" as NetworkId, frequency: "monthly" as RecurringPayment["frequency"], start: "" });
  const monthlyTotal = useMemo(
    () => recurring.filter((r) => r.active && ["USDC", "USDT"].includes(r.symbol)).reduce((s, r) => s + r.amount * ({ weekly: 4.33, biweekly: 2.17, monthly: 1, quarterly: 1 / 3 } as const)[r.frequency], 0),
    [recurring],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-[1.5rem] bg-warning/10 p-4 text-[13px] text-ink-soft">
        <Info className="size-4 shrink-0 text-warning" />
        <p className="flex-1">
          Schedules are saved here, but payments only run once on-chain automation is connected and you&apos;ve authorised each schedule with your wallet. In this demo nothing executes automatically.
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[14px] text-ink-soft">
          About <span className="font-medium text-ink">{monthlyTotal.toFixed(2)} USD</span> in stablecoins scheduled per month
        </p>
        <Button leading={<Plus />} onClick={() => setOpen(true)}>
          New schedule
        </Button>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {recurring.map((r) => (
          <Card key={r.id} tone="white" className={cn("p-4", !r.active && "opacity-70")}>
            <div className="flex items-start justify-between gap-2">
              <span className="pz-tile grid size-10 place-items-center rounded-xl">
                <Repeat className="size-4 text-mint" />
              </span>
              <Pill tone={r.active ? "emerald" : "neutral"}>{r.active ? "Active" : "Paused"}</Pill>
            </div>
            <p className="mt-3 text-[15px] font-medium">{r.label}</p>
            <p className="text-[12.5px] text-ink-muted">
              To {r.recipientHandle ?? r.recipient} · {getNetwork(r.network).name}
            </p>
            <p className="mt-3 text-[22px] font-medium tracking-heading">
              <TokenAmount amount={r.amount} symbol={r.symbol} />
              <span className="text-[13px] font-normal text-ink-muted"> / {r.frequency}</span>
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-[12.5px] text-ink-soft" suppressHydrationWarning>
              <CalendarClock className="size-3.5" /> Next: {formatDate(r.nextRun)}
            </p>
            <div className="mt-3 flex gap-2">
              <Button size="sm" variant="soft" leading={r.active ? <Pause /> : <Play />} onClick={() => update(r.id, { active: !r.active })}>
                {r.active ? "Pause" : "Resume"}
              </Button>
              <Button size="sm" variant="ghost" leading={<Trash2 />} onClick={() => setConfirmCancel(r)}>
                Cancel
              </Button>
            </div>
          </Card>
        ))}
      </div>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="New recurring payment"
        footer={
          <Button
            block
            disabled={!(Number(draft.amount) > 0) || !draft.label}
            onClick={() => {
              const nextRun = draft.start ? new Date(draft.start).toISOString() : new Date(Date.now() + 7 * 86_400_000).toISOString();
              add({ id: newId("r"), label: draft.label, recipient: draft.recipient, recipientHandle: draft.recipient.startsWith("@") ? draft.recipient : undefined, amount: Number(draft.amount), symbol: draft.symbol, network: draft.network, frequency: draft.frequency, nextRun, startedAt: new Date().toISOString(), active: true });
              toast.success("Schedule saved", "Authorise it with your wallet when automation is available.");
              setOpen(false);
            }}
          >
            Save schedule
          </Button>
        }
      >
        <div className="space-y-3">
          <Field label="Name" htmlFor="rp-label">
            <Input id="rp-label" value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="e.g. Rent share" />
          </Field>
          <Field label="Recipient" htmlFor="rp-to">
            <Select id="rp-to" value={draft.recipient} onChange={(e) => setDraft({ ...draft, recipient: e.target.value })}>
              {CONTACTS.map((c) => (
                <option key={c.id} value={c.handle ? `@${c.handle}` : c.name}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-[1fr_120px] gap-2">
            <Field label="Amount" htmlFor="rp-amt">
              <Input id="rp-amt" inputMode="decimal" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value.replace(/[^0-9.]/g, "") })} />
            </Field>
            <Field label="Asset" htmlFor="rp-asset">
              <Select id="rp-asset" value={draft.symbol} onChange={(e) => setDraft({ ...draft, symbol: e.target.value })}>
                {["USDC", "USDT", "ETH"].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Frequency" htmlFor="rp-freq">
              <Select id="rp-freq" value={draft.frequency} onChange={(e) => setDraft({ ...draft, frequency: e.target.value as RecurringPayment["frequency"] })}>
                <option value="weekly">Weekly</option>
                <option value="biweekly">Every 2 weeks</option>
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
              </Select>
            </Field>
            <Field label="Network" htmlFor="rp-net">
              <Select id="rp-net" value={draft.network} onChange={(e) => setDraft({ ...draft, network: e.target.value as NetworkId })}>
                {NETWORK_LIST.filter((n) => n.kind === "evm").map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="First payment" htmlFor="rp-start">
            <Input id="rp-start" type="date" value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.target.value })} />
          </Field>
        </div>
      </Sheet>

      <Sheet
        open={!!confirmCancel}
        onClose={() => setConfirmCancel(null)}
        title="Cancel this schedule?"
        description={confirmCancel ? `${confirmCancel.label} · ${confirmCancel.amount} ${confirmCancel.symbol} ${confirmCancel.frequency}` : undefined}
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button variant="soft" className="flex-1" onClick={() => setConfirmCancel(null)}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              className="flex-1"
              onClick={() => {
                if (confirmCancel) remove(confirmCancel.id);
                toast.success("Schedule cancelled");
                setConfirmCancel(null);
              }}
            >
              Cancel schedule
            </Button>
          </div>
        }
      >
        <p className="text-[14px] text-ink-soft">No further payments will be scheduled. Past payments aren&apos;t affected.</p>
      </Sheet>
    </div>
  );
}

export function PaymentsView() {
  const params = useSearchParams();
  const router = useRouter();
  const initial = params.get("tab") as Tab | null;
  const [tab, setTab] = useState<Tab>(initial && TABS.some((t) => t.value === initial) ? initial : "identity");
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] font-medium tracking-display text-ink">Payments</h1>
        <p className="text-[14px] text-ink-muted">One identity for your digital payments.</p>
      </div>
      <div className="max-w-full overflow-x-auto pb-1 [scrollbar-width:none]">
        <Segmented
          label="Payments section"
          value={tab}
          onChange={(t) => {
            setTab(t);
            router.replace(`/payments?tab=${t}`, { scroll: false });
          }}
          options={TABS}
        />
      </div>
      {tab === "identity" && <Identity />}
      {tab === "requests" && <Requests />}
      {tab === "links" && <Links />}
      {tab === "recipients" && <Recipients />}
      {tab === "history" && <History />}
      {tab === "recurring" && <RecurringTab />}
    </div>
  );
}
