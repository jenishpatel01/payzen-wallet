"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Archive, Ban, Coins, History, PencilLine, Plus, Search, Wallet } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Field, Input, Pill, Segmented, Select, Textarea } from "@/components/ui/primitives";
import { TokenBadge } from "@/components/ui/token-badge";
import { ApiError } from "@/lib/api/client";
import { myPortfolioApi, type EntryBody, type EntryDto, type EntryType, type ManualHoldingDetail } from "@/lib/api/portfolio";
import { FIAT_CATALOGUE, currencyDecimals, formatMoney, type FiatCurrency } from "@/lib/currencies";
import { toast } from "@/lib/store/toast";
import { checkDecimal } from "@/lib/portfolio-input";
import { cn } from "@/lib/utils";

const today = () => new Date().toISOString().slice(0, 10);

export const ENTRY_LABEL: Record<EntryType, string> = {
  BUY: "Buy",
  SELL: "Sell",
  DEPOSIT: "Deposit",
  WITHDRAWAL: "Withdrawal",
  TRANSFER_IN: "Transfer in",
  TRANSFER_OUT: "Transfer out",
  ADJUSTMENT: "Adjustment",
};
const CRYPTO_TYPES: EntryType[] = ["BUY", "SELL", "DEPOSIT", "WITHDRAWAL", "TRANSFER_IN", "TRANSFER_OUT", "ADJUSTMENT"];
const CASH_TYPES: EntryType[] = ["DEPOSIT", "WITHDRAWAL", "TRANSFER_IN", "TRANSFER_OUT", "ADJUSTMENT"];

export const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

/* ───────────────────────── Add holding ───────────────────────── */

export function AddHoldingSheet({ open, onClose, onAdded, displayCurrency }: { open: boolean; onClose: () => void; onAdded: () => void; displayCurrency: FiatCurrency }) {
  return (
    <Sheet open={open} onClose={onClose} title="Add to My Portfolio" description="Track an asset or cash by hand. Manual entries are labelled as manual and never change a wallet.">
      {open && <AddHoldingForm onDone={() => { onAdded(); onClose(); }} displayCurrency={displayCurrency} />}
    </Sheet>
  );
}

function AddHoldingForm({ onDone, displayCurrency }: { onDone: () => void; displayCurrency: FiatCurrency }) {
  const [kind, setKind] = useState<"CRYPTO" | "FIAT">("CRYPTO");
  const [catalogue, setCatalogue] = useState<{ marketId: string; symbol: string; name: string }[] | null>(null);
  const [query, setQuery] = useState("");
  const [marketId, setMarketId] = useState<string | null>(null);
  const [custom, setCustom] = useState(false);
  const [symbol, setSymbol] = useState("");
  const [name, setName] = useState("");
  const [cash, setCash] = useState<FiatCurrency>(displayCurrency);
  const [quantity, setQuantity] = useState("");
  const [price, setPrice] = useState("");
  const [costCurrency, setCostCurrency] = useState<FiatCurrency>(displayCurrency);
  const [date, setDate] = useState(today());
  const [network, setNetwork] = useState("");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    myPortfolioApi.catalogue().then(setCatalogue, () => setCatalogue([]));
  }, []);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (catalogue ?? []).filter((c) => !q || c.symbol.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)).slice(0, 8);
  }, [catalogue, query]);
  const picked = catalogue?.find((c) => c.marketId === marketId) ?? null;

  const submit = async () => {
    const e: Record<string, string | null> = {
      quantity: checkDecimal(quantity, { dp: kind === "FIAT" ? currencyDecimals(cash) : 18 }),
      price: kind === "CRYPTO" ? checkDecimal(price, { required: false }) : null,
      asset: kind === "CRYPTO" && !custom && !marketId ? "Choose an asset" : null,
      symbol: kind === "CRYPTO" && custom && !/^[A-Za-z0-9.]{1,12}$/.test(symbol.trim()) ? "1–12 letters or digits" : null,
      name: kind === "CRYPTO" && custom && !name.trim() ? "Required" : null,
      date: date > today() ? "Can't be in the future" : null,
    };
    setErrors(e);
    if (Object.values(e).some(Boolean)) return;
    setBusy(true);
    try {
      await myPortfolioApi.create({
        kind,
        ...(kind === "FIAT" ? { currency: cash, name: name.trim() || undefined } : custom ? { symbol: symbol.trim(), name: name.trim() } : { marketId }),
        quantity: quantity.trim().replace(/,/g, ""),
        averagePrice: kind === "CRYPTO" && price.trim() ? price.trim().replace(/,/g, "") : null,
        costCurrency: kind === "CRYPTO" ? costCurrency : undefined,
        acquiredAt: date ? new Date(`${date}T12:00:00Z`).toISOString() : null,
        network: network.trim() || null,
        notes: notes.trim() || null,
      });
      toast.success("Added to My Portfolio", kind === "FIAT" ? `${cash} cash` : (picked?.name ?? name));
      onDone();
    } catch (err) {
      toast.danger("Couldn't add it", errorText(err, "Please try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <Segmented
        label="What are you adding?"
        value={kind}
        onChange={(v) => {
          setKind(v);
          setErrors({});
        }}
        options={[
          { value: "CRYPTO", label: <span className="inline-flex items-center gap-1.5"><Coins className="size-4" /> Crypto</span> },
          { value: "FIAT", label: <span className="inline-flex items-center gap-1.5"><Wallet className="size-4" /> Cash</span> },
        ]}
      />

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={kind} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }} className="space-y-4">
          {kind === "CRYPTO" ? (
            custom ? (
              <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
                <Field label="Symbol" htmlFor="mp-symbol" error={errors.symbol ?? undefined}>
                  <Input id="mp-symbol" value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} maxLength={12} placeholder="XYZ" />
                </Field>
                <Field label="Name" htmlFor="mp-name" error={errors.name ?? undefined} hint="Custom assets have no live price.">
                  <Input id="mp-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="My token" />
                </Field>
                <button type="button" className="text-left text-[13px] text-emerald-deep underline-offset-2 hover:underline sm:col-span-2" onClick={() => setCustom(false)}>
                  Pick from the catalogue instead
                </button>
              </div>
            ) : (
              <div>
                <Field label="Asset" htmlFor="mp-search" error={errors.asset ?? undefined}>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
                    <Input id="mp-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search Bitcoin, ETH, USDT…" className="pl-10" autoComplete="off" />
                  </div>
                </Field>
                <ul className="mt-2 grid gap-1.5 sm:grid-cols-2" role="listbox" aria-label="Catalogue assets">
                  {catalogue === null && <li className="text-[13px] text-ink-muted">Loading the catalogue…</li>}
                  {matches.map((c) => (
                    <li key={c.marketId}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={marketId === c.marketId}
                        onClick={() => setMarketId(c.marketId)}
                        className={cn(
                          "flex w-full items-center gap-2.5 rounded-2xl px-3 py-2 text-left ring-1 transition-[background,box-shadow] duration-200",
                          marketId === c.marketId ? "bg-mint-pale ring-emerald/60" : "bg-card ring-ink/8 hover:ring-ink/20",
                        )}
                      >
                        <TokenBadge symbol={c.symbol} size={28} />
                        <span className="min-w-0">
                          <span className="block truncate text-[14px] font-medium text-ink">{c.name}</span>
                          <span className="block text-[12px] text-ink-muted">{c.symbol}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                <button type="button" className="mt-2 text-[13px] text-emerald-deep underline-offset-2 hover:underline" onClick={() => setCustom(true)}>
                  Not listed? Add a custom asset
                </button>
              </div>
            )
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Currency" htmlFor="mp-cash">
                <Select id="mp-cash" value={cash} onChange={(e) => setCash(e.target.value as FiatCurrency)}>
                  {FIAT_CATALOGUE.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} · {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Label" htmlFor="mp-cash-name" hint="Optional, e.g. Savings account">
                <Input id="mp-cash-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={`${cash} cash`} />
              </Field>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={kind === "FIAT" ? `Balance (${cash})` : "Quantity"} htmlFor="mp-qty" error={errors.quantity ?? undefined}>
              <Input id="mp-qty" value={quantity} onChange={(e) => setQuantity(e.target.value)} inputMode="decimal" placeholder={kind === "FIAT" ? "2500" : "0.25"} className="tabular" />
            </Field>
            {kind === "CRYPTO" && (
              <Field label="Average purchase price" htmlFor="mp-price" error={errors.price ?? undefined} hint="Optional. Without it, profit and loss shows as unknown.">
                <div className="flex gap-2">
                  <Input id="mp-price" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="Per unit" className="tabular" />
                  <Select aria-label="Price currency" value={costCurrency} onChange={(e) => setCostCurrency(e.target.value as FiatCurrency)} className="w-28 shrink-0">
                    {FIAT_CATALOGUE.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code}
                      </option>
                    ))}
                  </Select>
                </div>
              </Field>
            )}
            <Field label={kind === "FIAT" ? "As of" : "Purchase date"} htmlFor="mp-date" error={errors.date ?? undefined}>
              <Input id="mp-date" type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Network or place" htmlFor="mp-net" hint="Optional label, e.g. Ethereum, Ledger, Bank">
              <Input id="mp-net" value={network} onChange={(e) => setNetwork(e.target.value)} maxLength={40} />
            </Field>
          </div>
          <Field label="Notes" htmlFor="mp-notes" hint="Optional. Only you see these; they are never sent to PAYZEN AI.">
            <Textarea id="mp-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} rows={2} />
          </Field>
        </motion.div>
      </AnimatePresence>

      <Button block loading={busy} onClick={() => void submit()} leading={<Plus />}>
        Add holding
      </Button>
    </div>
  );
}

/* ───────────────────────── Holding detail + ledger ───────────────────────── */

export function HoldingSheet({ holdingId, onClose, onChanged }: { holdingId: string | null; onClose: () => void; onChanged: () => void }) {
  const [detail, setDetail] = useState<ManualHoldingDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<{ kind: "record" } | { kind: "correct"; entry: EntryDto } | { kind: "void"; entry: EntryDto } | { kind: "edit" } | null>(null);

  const load = (id: string) =>
    myPortfolioApi.holding(id).then(
      (d) => {
        setDetail(d);
        setError(null);
      },
      (err: unknown) => setError(errorText(err, "Couldn't load this holding.")),
    );

  // A different holding starts from a clean sheet (state adjusted during render, not in an effect).
  const [shownId, setShownId] = useState(holdingId);
  if (shownId !== holdingId) {
    setShownId(holdingId);
    setDetail(null);
    setError(null);
    setMode(null);
  }

  useEffect(() => {
    if (!holdingId) return;
    let live = true;
    myPortfolioApi.holding(holdingId).then(
      (d) => live && setDetail(d),
      (err: unknown) => live && setError(errorText(err, "Couldn't load this holding.")),
    );
    return () => {
      live = false;
    };
  }, [holdingId]);

  const changed = async () => {
    setMode(null);
    if (holdingId) await load(holdingId);
    onChanged();
  };

  const archive = async () => {
    if (!detail || !window.confirm(`Archive ${detail.name}? It leaves your totals; its entries are kept.`)) return;
    try {
      await myPortfolioApi.archive(detail.id);
      toast.success("Archived", detail.name);
      onChanged();
      onClose();
    } catch (err) {
      toast.danger("Couldn't archive", errorText(err, "Please try again."));
    }
  };

  return (
    <Sheet open={!!holdingId} onClose={onClose} size="lg" title={detail ? detail.name : "Holding"} description={detail ? `Manual ${detail.kind === "FIAT" ? "cash" : "holding"} · not an on-chain balance` : undefined}>
      {error && <p className="text-[14px] text-danger" role="alert">{error}</p>}
      {!detail && !error && <p className="text-[14px] text-ink-muted">Loading…</p>}
      {detail && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3 rounded-3xl bg-mist p-4">
            <TokenBadge symbol={detail.symbol} size={44} />
            <div className="min-w-0 flex-1">
              <p className="text-[22px] font-medium tracking-heading text-ink tabular">
                {detail.kind === "FIAT" ? formatMoney(detail.quantity, detail.symbol) : `${detail.quantity ?? "—"} ${detail.symbol}`}
              </p>
              {detail.costBasis && (
                <p className="text-[13px] text-ink-muted">
                  {detail.costBasis.complete && detail.costBasis.average
                    ? `Average cost ${formatMoney(detail.costBasis.average, detail.costBasis.currency)} · cost basis ${formatMoney(detail.costBasis.total, detail.costBasis.currency)}`
                    : "Cost basis incomplete: some units were added without a price"}
                  {detail.costBasis.realizedPnl !== null && detail.costBasis.realizedPnl !== "0.00" && ` · realized ${formatMoney(detail.costBasis.realizedPnl, detail.costBasis.currency, { signed: true })}`}
                </p>
              )}
            </div>
            <div className="flex gap-2">
              <Button size="sm" leading={<Plus />} onClick={() => setMode({ kind: "record" })}>
                Record
              </Button>
              <Button size="sm" variant="secondary" leading={<PencilLine />} onClick={() => setMode({ kind: "edit" })}>
                Edit
              </Button>
              <Button size="sm" variant="ghost" leading={<Archive />} onClick={() => void archive()}>
                Archive
              </Button>
            </div>
          </div>

          <AnimatePresence mode="wait" initial={false}>
            {mode && (
              <motion.div key={mode.kind + ("entry" in mode ? mode.entry.id : "")} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.22 }} className="overflow-hidden">
                <div className="rounded-3xl p-4 ring-1 ring-ink/10">
                  {mode.kind === "edit" ? (
                    <EditHoldingForm detail={detail} onDone={() => void changed()} onCancel={() => setMode(null)} />
                  ) : mode.kind === "void" ? (
                    <VoidForm entry={mode.entry} onDone={() => void changed()} onCancel={() => setMode(null)} />
                  ) : (
                    <EntryForm detail={detail} entry={mode.kind === "correct" ? mode.entry : null} onDone={() => void changed()} onCancel={() => setMode(null)} />
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <section aria-labelledby="ledger-title">
            <h3 id="ledger-title" className="mb-2 flex items-center gap-2 text-[14px] font-medium text-ink">
              <History className="size-4" /> Ledger
            </h3>
            <p className="mb-3 text-[12.5px] text-ink-muted">Entries are never edited in place. A correction adds a new entry and keeps the original, marked corrected.</p>
            <ol className="space-y-2">
              {detail.entries.map((e) => (
                <li key={e.id} className={cn("flex flex-wrap items-center gap-3 rounded-2xl bg-card px-4 py-3 ring-1 ring-ink/8", e.status !== "active" && "opacity-60")}>
                  <span className="w-28 shrink-0">
                    <span className="block text-[14px] font-medium text-ink">{ENTRY_LABEL[e.type]}</span>
                    <span className="block text-[12px] text-ink-muted">{new Date(e.occurredAt).toLocaleDateString()}</span>
                  </span>
                  <span className="min-w-0 flex-1 text-[13.5px] tabular text-ink-soft">
                    {detail.kind === "FIAT" ? formatMoney(e.quantity, detail.symbol) : `${e.quantity} ${detail.symbol}`}
                    {e.unitPrice && ` @ ${formatMoney(e.unitPrice, detail.costCurrency)}`}
                    {e.fee && ` · fee ${formatMoney(e.fee, detail.costCurrency)}`}
                    {e.note && <span className="block truncate text-[12px] text-ink-muted">{e.note}</span>}
                    {e.voidReason && <span className="block text-[12px] text-ink-muted">Voided: {e.voidReason}</span>}
                  </span>
                  {e.status === "active" ? (
                    <span className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setMode({ kind: "correct", entry: e })} aria-label={`Correct ${ENTRY_LABEL[e.type]} on ${new Date(e.occurredAt).toLocaleDateString()}`}>
                        Correct
                      </Button>
                      <Button size="sm" variant="ghost" leading={<Ban />} onClick={() => setMode({ kind: "void", entry: e })} aria-label={`Void ${ENTRY_LABEL[e.type]} on ${new Date(e.occurredAt).toLocaleDateString()}`}>
                        Void
                      </Button>
                    </span>
                  ) : (
                    <Pill tone={e.status === "voided" ? "danger" : "neutral"}>{e.status}</Pill>
                  )}
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
    </Sheet>
  );
}

function EntryForm({ detail, entry, onDone, onCancel }: { detail: ManualHoldingDetail; entry: EntryDto | null; onDone: () => void; onCancel: () => void }) {
  const cash = detail.kind === "FIAT";
  const [type, setType] = useState<EntryType>(entry?.type ?? (cash ? "DEPOSIT" : "BUY"));
  const [quantity, setQuantity] = useState(entry?.quantity ?? "");
  const [price, setPrice] = useState(entry?.unitPrice ?? "");
  const [fee, setFee] = useState(entry?.fee ?? "");
  const [date, setDate] = useState(entry ? entry.occurredAt.slice(0, 10) : today());
  const [note, setNote] = useState(entry?.note ?? "");
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState(false);
  const priced = !cash && (type === "BUY" || type === "SELL" || type === "DEPOSIT" || type === "TRANSFER_IN");

  const submit = async () => {
    const e = {
      quantity: checkDecimal(quantity, { signed: type === "ADJUSTMENT", dp: cash ? currencyDecimals(detail.symbol) : 18 }),
      price: priced ? checkDecimal(price, { required: type === "SELL" }) : null,
      fee: !cash ? checkDecimal(fee, { required: false }) : null,
      date: date > today() ? "Can't be in the future" : null,
    };
    setErrors(e);
    if (Object.values(e).some(Boolean)) return;
    const body: EntryBody = {
      type,
      quantity: quantity.trim().replace(/,/g, ""),
      unitPrice: priced && price.trim() ? price.trim().replace(/,/g, "") : null,
      fee: !cash && fee.trim() ? fee.trim().replace(/,/g, "") : null,
      occurredAt: new Date(`${date}T12:00:00Z`).toISOString(),
      note: note.trim() || null,
    };
    setBusy(true);
    try {
      if (entry) await myPortfolioApi.correct(entry.id, body);
      else await myPortfolioApi.addEntry(detail.id, body);
      toast.success(entry ? "Correction recorded" : "Recorded", ENTRY_LABEL[type]);
      onDone();
    } catch (err) {
      toast.danger(entry ? "Couldn't correct it" : "Couldn't record it", errorText(err, "Please try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-[14px] font-medium text-ink">{entry ? "Correct this entry" : "Record a transaction"}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Type" htmlFor="en-type">
          <Select id="en-type" value={type} onChange={(e) => setType(e.target.value as EntryType)}>
            {(cash ? CASH_TYPES : CRYPTO_TYPES).map((t) => (
              <option key={t} value={t}>
                {ENTRY_LABEL[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={type === "ADJUSTMENT" ? "Change (+ or −)" : cash ? `Amount (${detail.symbol})` : "Quantity"} htmlFor="en-qty" error={errors.quantity ?? undefined}>
          <Input id="en-qty" value={quantity} onChange={(e) => setQuantity(e.target.value)} inputMode="decimal" className="tabular" />
        </Field>
        {priced && (
          <Field label={`${type === "SELL" ? "Sale" : type === "BUY" ? "Purchase" : "Cost"} price per unit (${detail.costCurrency})`} htmlFor="en-price" error={errors.price ?? undefined} hint={type === "SELL" ? undefined : "Optional"}>
            <Input id="en-price" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" className="tabular" />
          </Field>
        )}
        {!cash && (
          <Field label={`Fee (${detail.costCurrency})`} htmlFor="en-fee" error={errors.fee ?? undefined} hint="Optional">
            <Input id="en-fee" value={fee} onChange={(e) => setFee(e.target.value)} inputMode="decimal" className="tabular" />
          </Field>
        )}
        <Field label="Date" htmlFor="en-date" error={errors.date ?? undefined}>
          <Input id="en-date" type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Note" htmlFor="en-note" hint="Optional">
          <Input id="en-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </Field>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" loading={busy} onClick={() => void submit()}>
          {entry ? "Save correction" : "Record"}
        </Button>
      </div>
    </div>
  );
}

function VoidForm({ entry, onDone, onCancel }: { entry: EntryDto; onDone: () => void; onCancel: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!reason.trim()) return;
    setBusy(true);
    try {
      await myPortfolioApi.void(entry.id, reason.trim());
      toast.success("Entry voided", "It stays in the ledger with your reason.");
      onDone();
    } catch (err) {
      toast.danger("Couldn't void it", errorText(err, "Please try again."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      <p className="text-[14px] font-medium text-ink">Void this {ENTRY_LABEL[entry.type].toLowerCase()}?</p>
      <Field label="Reason" htmlFor="void-reason" hint="Kept in the ledger.">
        <Input id="void-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Entered twice" />
      </Field>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" variant="destructive" loading={busy} disabled={!reason.trim()} onClick={() => void submit()}>
          Void entry
        </Button>
      </div>
    </div>
  );
}

function EditHoldingForm({ detail, onDone, onCancel }: { detail: ManualHoldingDetail; onDone: () => void; onCancel: () => void }) {
  const [name, setName] = useState(detail.name);
  const [network, setNetwork] = useState(detail.network ?? "");
  const [notes, setNotes] = useState(detail.notes ?? "");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await myPortfolioApi.update(detail.id, { name: name.trim(), network: network.trim() || null, notes: notes.trim() || null });
      toast.success("Saved", name.trim());
      onDone();
    } catch (err) {
      toast.danger("Couldn't save", errorText(err, "Please try again."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" htmlFor="eh-name">
          <Input id="eh-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </Field>
        <Field label="Network or place" htmlFor="eh-net">
          <Input id="eh-net" value={network} onChange={(e) => setNetwork(e.target.value)} maxLength={40} />
        </Field>
      </div>
      <Field label="Notes" htmlFor="eh-notes">
        <Textarea id="eh-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} rows={2} />
      </Field>
      <p className="text-[12px] text-ink-muted">To change the quantity, record a transaction or correct an entry.</p>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" loading={busy} onClick={() => void submit()}>
          Save
        </Button>
      </div>
    </div>
  );
}
