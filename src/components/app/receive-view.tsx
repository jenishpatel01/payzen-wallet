"use client";
import { RippleButton } from "@/components/ui/ripple-button";

import { SelectMenu } from "@/components/ui/select-menu";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { AlertTriangle, AtSign, Check, Copy, Link2, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, Field, Input, Segmented } from "@/components/ui/primitives";
import { TokenBadge } from "@/components/ui/token-badge";
import { PayzenMark } from "@/components/brand/payzen-mark";
import { useWallet } from "@/lib/store/wallet";
import { ASSET_LIST, getNetwork, NETWORK_LIST } from "@/lib/data/catalog";
import { copyToClipboard } from "@/lib/utils";
import { shortAddress } from "@/lib/format";
import { toast } from "@/lib/store/toast";
import type { NetworkId } from "@/lib/types";

export function ReceiveView() {
  const wallets = useWallet((s) => s.wallets);
  const username = useWallet((s) => s.username);
  // ?asset=SYMBOL (e.g. from Markets): start on a wallet + network that can actually receive it.
  const requested = useSearchParams().get("asset")?.toUpperCase() ?? null;
  const [initial] = useState(() => {
    const a = requested ? ASSET_LIST.find((x) => x.symbol === requested) : undefined;
    if (!a) return null;
    for (const w of wallets) {
      const k = w.address.startsWith("0x") ? "evm" : w.address.startsWith("bc1") ? "utxo" : "solana";
      const n = a.networks.find((id) => getNetwork(id).kind === k);
      if (n) return { walletId: w.id, network: n, symbol: a.symbol };
    }
    return null;
  });
  const [walletId, setWalletId] = useState(initial?.walletId ?? wallets[0].id);
  const wallet = wallets.find((w) => w.id === walletId) ?? wallets[0];
  // Networks this wallet's address format supports
  const kind = wallet.address.startsWith("0x") ? "evm" : wallet.address.startsWith("bc1") ? "utxo" : "solana";
  const networks = NETWORK_LIST.filter((n) => (kind === "evm" ? n.kind === "evm" : kind === "solana" ? n.kind === "solana" : n.kind === "utxo"));
  const [network, setNetwork] = useState<NetworkId>(initial?.network ?? networks[0].id);
  const net = getNetwork(networks.some((n) => n.id === network) ? network : networks[0].id);
  const assets = ASSET_LIST.filter((a) => a.networks.includes(net.id));
  const [symbol, setSymbol] = useState(initial?.symbol ?? "USDC");
  const asset = assets.find((a) => a.symbol === symbol) ?? assets[0];
  const [mode, setMode] = useState<"address" | "request">("address");
  const [reqAmount, setReqAmount] = useState("");
  const [copied, setCopied] = useState<string | null>(null);

  const address = wallet.address;
  const scheme = net.kind === "evm" ? "ethereum" : net.kind === "solana" ? "solana" : "bitcoin";
  const requestUri = Number(reqAmount) > 0 ? `${scheme}:${address}?amount=${Number(reqAmount)}&asset=${asset?.symbol ?? ""}` : `${scheme}:${address}`;
  const link = `pay.payzen.demo/${username}${Number(reqAmount) > 0 ? `?amount=${reqAmount}&asset=${asset?.symbol}&network=${net.id}` : ""}`;

  const copy = async (value: string, label: string) => {
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopied(label);
      toast.success(`${label} copied`);
      setTimeout(() => setCopied(null), 1500);
    }
  };

  const share = async () => {
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    const text = `Pay me ${Number(reqAmount) > 0 ? `${reqAmount} ${asset?.symbol} ` : ""}on ${net.name} with PAYZEN: @${username} (${address})`;
    if (nav.share) {
      try {
        await nav.share({ title: "My PAYZEN address", text });
        return;
      } catch {
        return;
      }
    }
    await copy(text, "Payment details");
  };

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-5">
        <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] font-medium tracking-display text-ink">Receive</h1>
        <p className="text-[14px] text-ink-muted">Share your address, QR code or @username.</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_1.05fr]">
        <Card className="space-y-4 p-5 sm:p-6">
          <Field label="Wallet" htmlFor="rcv-wallet">
            <SelectMenu id="rcv-wallet" value={walletId} onChange={setWalletId} options={wallets.map((w) => ({ value: w.id, label: w.name }))} />
          </Field>
          <div>
            <p className="mb-2 text-[13px] font-medium text-ink-soft">Network</p>
            <div className="flex flex-wrap gap-2">
              {networks.map((n) => (
                <RippleButton
                  key={n.id}
                  type="button"
                  aria-pressed={net.id === n.id}
                  onClick={() => setNetwork(n.id)}
                  className={`flex h-9 items-center gap-2 rounded-full px-3.5 text-[13px] font-medium ring-1 transition-colors ${net.id === n.id ? "bg-obsidian text-paper ring-obsidian" : "bg-card text-ink ring-ink/10 hover:bg-mist"}`}
                >
                  <span className="size-2 rounded-full" style={{ background: n.accent }} /> {n.name}
                </RippleButton>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-2 text-[13px] font-medium text-ink-soft">Asset</p>
            <div className="flex flex-wrap gap-2">
              {assets.map((a) => (
                <RippleButton
                  key={a.symbol}
                  type="button"
                  aria-pressed={asset?.symbol === a.symbol}
                  onClick={() => setSymbol(a.symbol)}
                  className={`flex items-center gap-1.5 rounded-full py-1 pl-1 pr-3 text-[13px] font-medium ring-1 ${asset?.symbol === a.symbol ? "bg-obsidian text-paper ring-obsidian" : "bg-card text-ink ring-ink/10 hover:bg-mist"}`}
                >
                  <TokenBadge symbol={a.symbol} size={24} /> {a.symbol}
                </RippleButton>
              ))}
            </div>
          </div>
          <div className="flex gap-3 rounded-2xl bg-warning/10 p-3.5 text-[13px] text-ink-soft">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
            <p>
              Only send <strong className="font-medium text-ink">{asset?.symbol}</strong> on <strong className="font-medium text-ink">{net.name}</strong> to this address. Assets sent on another network may be lost.
            </p>
          </div>
          <div className="rounded-2xl bg-card p-4 shadow-[var(--shadow-card)]">
            <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
              <AtSign className="size-4 text-emerald-deep" /> Your PAYZEN identity
            </p>
            <p className="mt-1 text-[22px] font-medium tracking-heading">@{username}</p>
            <p className="text-[12.5px] text-ink-muted">PAYZEN users can pay you by name. No address needed.</p>
          </div>
        </Card>

        <Card tone="white" className="flex flex-col items-center p-5 text-center sm:p-7">
          <Segmented
            label="Receive mode"
            size="sm"
            value={mode}
            onChange={setMode}
            options={[
              { value: "address", label: "My address" },
              { value: "request", label: "Request amount" },
            ]}
          />
          {mode === "request" && (
            <div className="mt-4 w-full max-w-xs">
              <Field label={`Amount in ${asset?.symbol}`} htmlFor="req-amt">
                <Input id="req-amt" inputMode="decimal" value={reqAmount} onChange={(e) => setReqAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0.00" className="text-center text-[18px]" />
              </Field>
            </div>
          )}
          <div className="relative mt-5 rounded-[2rem] bg-white p-5 ring-1 ring-ink/10">
            <QRCodeSVG value={requestUri} size={208} level="M" fgColor="#101313" bgColor="#FFFFFF" marginSize={0} title={`QR code for ${shortAddress(address)}`} />
            <span className="absolute left-1/2 top-1/2 grid size-12 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-2xl bg-white ring-4 ring-white">
              <PayzenMark className="size-8" />
            </span>
          </div>
          <p className="mt-4 text-[13px] text-ink-muted">
            {wallet.name} · {net.name}
          </p>
          <p className="mt-1 max-w-[22rem] break-all font-mono text-[13px] text-ink">{address}</p>
          <div className="mt-5 grid w-full max-w-sm grid-cols-2 gap-2">
            <Button variant="primary" leading={copied === "Address" ? <Check /> : <Copy />} onClick={() => copy(address, "Address")}>
              {copied === "Address" ? "Copied" : "Copy address"}
            </Button>
            <Button variant="secondary" leading={<Share2 />} onClick={share}>
              Share
            </Button>
            <Button variant="soft" className="col-span-2" leading={copied === "Payment link" ? <Check /> : <Link2 />} onClick={() => copy(`https://${link}`, "Payment link")}>
              <span className="truncate">{link}</span>
            </Button>
          </div>
          <p className="mt-3 text-[11.5px] text-ink-muted">Demo address and link. Don&apos;t send real funds.</p>
        </Card>
      </div>
    </div>
  );
}
