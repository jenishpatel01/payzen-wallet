"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { AlertTriangle, AtSign, Check, Copy, FileText, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, Field, Input, Segmented } from "@/components/ui/primitives";
import { SelectMenu } from "@/components/ui/select-menu";
import { TokenBadge } from "@/components/ui/token-badge";
import { ErrorNote } from "@/components/app/live-tx";
import { newIdempotencyKey } from "@/lib/api/client";
import { paymentsApi } from "@/lib/api/endpoints";
import type { PaymentRequestDto } from "@/lib/api/types";
import { checkAmount } from "@/lib/live/amounts";
import { useLive } from "@/lib/live/session";
import { toast } from "@/lib/store/toast";
import { useWallet } from "@/lib/store/wallet";
import { copyToClipboard } from "@/lib/utils";
import { cn } from "@/lib/utils";

/**
 * Live receive: the wallet's real public address on a supported testnet,
 * a network-specific QR (EIP-681 with chain id, so wallets can't pick the
 * wrong chain), and real payment requests created through the API.
 */
export function LiveReceive() {
  const params = useSearchParams();
  const networks = useLive((s) => s.networks);
  const assets = useLive((s) => s.assets);
  const walletDtos = useLive((s) => s.walletDtos);
  const username = useWallet((s) => s.username);
  const evmNets = useMemo(() => networks.filter((n) => n.transactable && n.family === "evm"), [networks]);

  const [walletId, setWalletId] = useState(walletDtos[0]?.id ?? "");
  const [networkId, setNetworkId] = useState(evmNets[0]?.id ?? "");
  const net = evmNets.find((n) => n.id === networkId) ?? evmNets[0] ?? null;
  const netAssets = assets.filter((a) => a.networkId === net?.id);
  const wanted = params.get("asset")?.toUpperCase();
  const [assetId, setAssetId] = useState<string | null>(null);
  const asset = netAssets.find((a) => a.id === assetId) ?? netAssets.find((a) => a.symbol.toUpperCase() === wanted) ?? netAssets.find((a) => a.kind === "native") ?? netAssets[0] ?? null;
  const wallet = walletDtos.find((w) => w.id === walletId) ?? walletDtos[0];
  const account = wallet?.accounts.find((a) => a.family === "evm") ?? null;

  const [mode, setMode] = useState<"address" | "request">("address");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [payer, setPayer] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [request, setRequest] = useState<PaymentRequestDto | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  if (!account || !net)
    return (
      <div className="mx-auto max-w-3xl">
        <Card>
          <EmptyState
            title={net ? "This wallet has no EVM address" : "No testnet is available"}
            body={net ? "Pick or add a wallet with an EVM account to receive on these testnets." : "The service has no network provider configured right now, so there is no network to receive on. Try again later."}
          />
        </Card>
      </div>
    );
  const address = account.address;
  // EIP-681: native = ethereum:<addr>@<chainId>; token = ethereum:<token>@<chainId>/transfer?address=<addr>
  const uri = asset && asset.kind !== "native" && asset.contractAddress ? `ethereum:${asset.contractAddress}@${net.chainId}/transfer?address=${address}` : `ethereum:${address}@${net.chainId}`;

  const copy = async (text: string, label: string) => {
    if (await copyToClipboard(text)) {
      setCopied(label);
      toast.success(`${label} copied`);
      window.setTimeout(() => setCopied(null), 1500);
    }
  };

  const amountError = amount ? checkAmount(amount, asset?.decimals ?? 18) : null;

  const createRequest = async () => {
    if (!asset || amountError || !amount) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await paymentsApi.createRequest({ networkId: net.id, assetId: asset.id, amount: amount.trim(), receiveAccountId: account.id, payerUsername: payer.trim().replace(/^@/, "") || undefined, note: note.trim() || undefined }, newIdempotencyKey());
      setRequest(r);
      void useLive.getState().sync(["payments"]);
      toast.success("Payment request created", `Reference ${r.reference}`);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-5">
        <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] font-medium tracking-display text-ink">Receive</h1>
        <p className="text-[14px] text-ink-muted">Share your address, a QR code or @username. Testnets only.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-[1fr_300px]">
        <Card className="space-y-5 p-5 sm:p-6">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Wallet" htmlFor="lr-wallet">
              <SelectMenu id="lr-wallet" value={wallet.id} onChange={setWalletId} options={walletDtos.map((w) => ({ value: w.id, label: w.name }))} />
            </Field>
            <Field label="Network" htmlFor="lr-net">
              <SelectMenu
                id="lr-net"
                value={net.id}
                onChange={(v) => {
                  setNetworkId(v);
                  setAssetId(null);
                  setRequest(null);
                }}
                options={evmNets.map((n) => ({ value: n.id, label: n.name }))}
              />
            </Field>
          </div>
          <div>
            <p className="mb-2 text-[13px] font-medium text-ink-soft">Asset</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Asset">
              {netAssets.map((a) => (
                <button key={a.id} type="button" role="radio" aria-checked={a.id === asset?.id} onClick={() => { setAssetId(a.id); setRequest(null); }} className={cn("flex items-center gap-2 rounded-full py-1.5 pl-1.5 pr-3.5 text-[13.5px] font-medium ring-1", a.id === asset?.id ? "bg-obsidian text-paper ring-obsidian" : "bg-card text-ink ring-ink/10 hover:bg-mist")}>
                  <TokenBadge symbol={a.symbol} size={24} />
                  {a.symbol}
                </button>
              ))}
            </div>
          </div>
          <div className="flex gap-3 rounded-2xl bg-warning/10 p-3.5 text-[13px] text-ink-soft">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
            <p>
              Only send <strong className="font-medium text-ink">{asset?.symbol}</strong> on <strong className="font-medium text-ink">{net.name}</strong> to this address. Assets sent on another network may be lost.
            </p>
          </div>
          <Segmented label="Receive mode" value={mode} onChange={setMode} options={[{ value: "address", label: "Address" }, { value: "request", label: "Request an amount" }] as const} />
          {mode === "request" && (
            <div className="space-y-3">
              <Field label={`Amount (${asset?.symbol ?? ""})`} htmlFor="lr-amount" error={amountError ?? undefined}>
                <Input id="lr-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0.0" />
              </Field>
              <Field label="From (optional @username)" htmlFor="lr-payer">
                <Input id="lr-payer" value={payer} onChange={(e) => setPayer(e.target.value)} placeholder="@riya" />
              </Field>
              <Field label="Note (optional)" htmlFor="lr-note">
                <Input id="lr-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={140} placeholder="What it's for" />
              </Field>
              <ErrorNote err={err} />
              <Button block loading={busy} disabled={!amount || !!amountError} leading={<FileText />} onClick={() => void createRequest()}>
                Create payment request
              </Button>
              <p className="text-[12px] text-ink-muted">A request is not proof of payment. It&apos;s marked paid only when a matching transaction confirms on-chain.</p>
            </div>
          )}
        </Card>

        <Card tone="white" className="flex flex-col items-center p-5 text-center">
          <div className="rounded-3xl bg-white p-4 shadow-[var(--shadow-card)]">
            <QRCodeSVG value={request?.qr.uri ?? uri} size={208} level="M" fgColor="#101313" bgColor="#FFFFFF" marginSize={0} title={`QR code for ${address}`} />
          </div>
          <p className="mt-3 text-[12px] text-ink-muted">{request ? `Request ${request.reference} · ${request.amount.formatted} ${request.asset.symbol}` : `${asset?.symbol ?? ""} on ${net.name}`}</p>
          <p className="mt-2 break-all font-mono text-[12.5px] text-ink">{address}</p>
          <div className="mt-4 grid w-full grid-cols-2 gap-2">
            <Button leading={copied === "Address" ? <Check /> : <Copy />} onClick={() => void copy(address, "Address")}>
              Copy
            </Button>
            <Button
              variant="secondary"
              leading={<Share2 />}
              onClick={() => {
                const text = `My ${net.name} address: ${address}`;
                if (navigator.share) void navigator.share({ title: "PAYZEN address", text }).catch(() => undefined);
                else void copy(text, "Address");
              }}
            >
              Share
            </Button>
          </div>
          {username ? (
            <p className="mt-4 flex items-center gap-1.5 text-[13px] text-ink-soft">
              <AtSign className="size-3.5" /> PAYZEN users can pay you at <span className="font-medium text-ink">@{username}</span>
            </p>
          ) : (
            <Button className="mt-4" size="sm" variant="ghost" href="/settings#profile">
              Claim a @username
            </Button>
          )}
        </Card>
      </div>
    </div>
  );
}
