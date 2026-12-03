import { useMemo, useState } from "react";
import { Share, StyleSheet, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { useMutation } from "@tanstack/react-query";
import { Copy, Share2 } from "lucide-react-native";
import { errorMessage, idempotencyKey } from "@/lib/api/client";
import { payments } from "@/lib/api/endpoints";
import { token } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { useApp } from "@/store/app";
import { radius, space, useTheme } from "@/theme";
import { familyOfNetwork } from "@/lib/recipient";
import { Button, EmptyState, Field, Notice, PressScale, Screen, Segmented, Txt } from "@/components/ui";
import { AmountInput, AssetIcon, AssetSelectorSheet, QRDisplay, SelectorField } from "@/components/wallet";
import { useOverview, useProfile, useWallets } from "@/data/hooks";
import type { Holding } from "@/data/types";

const familyOf = familyOfNetwork;

/** Receive: right address + QR for the chosen asset/network, wrong-network warning, optional amount request. */
export default function Receive() {
  const { c } = useTheme();
  const params = useLocalSearchParams<{ key?: string; tab?: string }>();
  const mode = useApp((s) => s.mode);
  const overview = useOverview();
  const wallets = useWallets();
  const profile = useProfile();
  const [tab, setTab] = useState<"address" | "request">(params.tab === "request" ? "request" : "address");
  const [picked, setPicked] = useState<Holding | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);

  const holdings = overview.data?.holdings ?? [];
  const h = picked ?? holdings.find((x) => x.key === params.key) ?? holdings[0] ?? null;
  const address = useMemo(() => {
    if (!h) return null;
    const w = wallets.data?.find((x) => x.id === h.walletId);
    return w?.accounts.find((a) => a.id === h.accountId)?.address ?? w?.accounts.find((a) => a.family === familyOf(h.networkId))?.address ?? null;
  }, [h, wallets.data]);

  const request = useMutation({
    mutationFn: async () => {
      if (!h?.assetId) throw new Error("Pick an asset");
      return payments.createRequest({ networkId: h.networkId, assetId: h.assetId, amount, receiveAccountId: h.accountId, note: note || undefined }, idempotencyKey());
    },
    onSuccess: () => haptic.success(),
  });

  const copy = async () => {
    if (!address) return;
    await Clipboard.setStringAsync(address);
    haptic.success();
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  const share = () => address && h && Share.share({ message: `My ${h.symbol} address on ${h.networkName}:\n${address}\n\nOnly send ${h.symbol} on ${h.networkName} to this address.` });

  if (!overview.isLoading && !h) return <Screen title="Receive" nav="close"><EmptyState title="No wallet yet" body="Create or import a wallet to get a receiving address." /></Screen>;

  const qrValue = tab === "request" && request.data ? request.data.qr.uri : address ?? "";
  return (
    <Screen title="Receive" nav="close">
      <Segmented
        value={tab}
        onChange={setTab}
        label="Receive mode"
        options={[
          { value: "address", label: "Address" },
          { value: "request", label: "Request amount" },
        ]}
      />
      <View style={{ marginTop: space.lg }}>
        <SelectorField label="Asset and network" value={h ? `${h.symbol} · ${h.networkName}` : undefined} left={h ? <AssetIcon symbol={h.symbol} networkId={h.networkId} size={28} /> : null} onPress={() => setPickerOpen(true)} />
      </View>

      {h ? (
        <View style={{ marginTop: space.lg }}>
          <Notice tone="warning" title={`Only ${h.symbol} on ${h.networkName}`}>
            {`Send only ${h.symbol} on the ${h.networkName} network to this address. Assets sent on a different network may be lost.${familyOf(h.networkId) === "evm" ? " This 0x address is the same on every EVM network, so check the network the sender uses." : familyOf(h.networkId) === "tron" ? " TRON addresses start with T: never send from an exchange's EVM or BNB network to it." : ""}`}
          </Notice>
        </View>
      ) : null}

      {tab === "request" && !request.data ? (
        <View style={{ marginTop: space.xl, gap: space.lg }}>
          {h ? <AmountInput value={amount} onChange={setAmount} symbol={h.symbol} decimals={Math.min(h.decimals, 18)} available={null} price={h.price} /> : null}
          <Field label="Note (optional)" value={note} onChangeText={setNote} placeholder="What's it for?" maxLength={140} />
          {request.error ? <Notice tone="danger">{errorMessage(request.error)}</Notice> : null}
          {mode === "live" ? (
            <Button label="Create request" onPress={() => request.mutate()} loading={request.isPending} disabled={!amount || !/[1-9]/.test(amount) || !h?.assetId} />
          ) : (
            <Notice tone="info">Preview: payment requests are created on the PAYZEN server with a reference and QR. Sign in to create one.</Notice>
          )}
        </View>
      ) : address ? (
        <View style={{ marginTop: space.xl, alignItems: "center", gap: space.lg }}>
          <QRDisplay value={qrValue} />
          {tab === "request" && request.data ? (
            <View style={{ alignItems: "center", gap: 2 }}>
              <Txt v="title2">{token(request.data.amount.formatted, request.data.asset.symbol)}</Txt>
              <Txt v="caption" c="textSecondary">
                Ref {request.data.reference} · a request is not proof of payment
              </Txt>
            </View>
          ) : null}
          <PressScale onPress={copy} accessibilityLabel="Copy address" style={[styles.addr, { backgroundColor: c.surface, borderColor: c.border }]}>
            {/* Two balanced lines: full address stays visible on narrow phones and is easier to compare. */}
            <Txt v="mono" center selectable style={{ flex: 1 }} accessibilityLabel={address}>
              {address.length > 24 ? `${address.slice(0, Math.ceil(address.length / 2))}\n${address.slice(Math.ceil(address.length / 2))}` : address}
            </Txt>
          </PressScale>
          <View style={{ flexDirection: "row", gap: space.md, alignSelf: "stretch" }}>
            <Button label={copied ? "Copied" : "Copy"} variant="secondary" icon={<Copy size={16} color={c.text} />} onPress={copy} style={{ flex: 1 }} />
            <Button label="Share" variant="secondary" icon={<Share2 size={16} color={c.text} />} onPress={share} style={{ flex: 1 }} />
          </View>
          {profile.data?.username ? (
            <Txt v="small" c="textSecondary" center>
              PAYZEN users can also pay you at{" "}
              <Txt v="small" c="accent">
                @{profile.data.username}
              </Txt>
            </Txt>
          ) : null}
        </View>
      ) : (
        <Txt v="small" c="textSecondary" style={{ marginTop: space.xl }} center>
          This wallet has no {h ? familyOf(h.networkId).toUpperCase() : ""} address yet.
        </Txt>
      )}

      <AssetSelectorSheet visible={pickerOpen} onClose={() => setPickerOpen(false)} holdings={holdings} selectedKey={h?.key} onSelect={(x) => (setPicked(x), request.reset())} title="Receive" />
    </Screen>
  );
}

const styles = StyleSheet.create({
  addr: { flexDirection: "row", alignSelf: "stretch", padding: space.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
});
