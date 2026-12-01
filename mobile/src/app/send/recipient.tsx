import { useState } from "react";
import { View } from "react-native";
import { Redirect, router } from "expo-router";
import { BadgeCheck } from "lucide-react-native";
import { ApiError } from "@/lib/api/client";
import { payments } from "@/lib/api/endpoints";
import { shortAddress } from "@/lib/format";
import { useApp } from "@/store/app";
import { useSend } from "@/store/session";
import { space, useTheme } from "@/theme";
import { Button, Notice, PressScale, Screen, SectionHeader, Txt } from "@/components/ui";
import { AddressInput, AssetIcon, checkRecipientFormat } from "@/components/wallet";
import { Steps } from "@/components/wallet/Steps";
import { useContacts } from "@/data/hooks";

const familyOf = (networkId: string) => (networkId.startsWith("solana") ? "solana" : networkId.startsWith("bitcoin") ? "bitcoin" : "evm");
/** Same first and last 4 characters as a saved contact, but a different address. */
const lookalike = (a: string, b: string) => a.toLowerCase() !== b.toLowerCase() && a.length > 12 && a.slice(0, 6).toLowerCase() === b.slice(0, 6).toLowerCase() && a.slice(-4).toLowerCase() === b.slice(-4).toLowerCase();

/** Step 2: recipient by address, scanned QR, contact or @username. */
export default function SendRecipient() {
  const { c } = useTheme();
  const mode = useApp((s) => s.mode);
  const { holding, to, patch } = useSend();
  const contacts = useContacts();
  const [resolved, setResolved] = useState<{ label: string; address: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  // The field is bound to the send draft, so an address scanned from QR appears here directly.
  const value = to;
  const setValue = (v: string) => {
    patch({ to: v, toLabel: null });
    setResolved(null);
    setError(null);
  };

  if (!holding) return <Redirect href="/send" />;
  const family = familyOf(holding.networkId);
  const formatError = checkRecipientFormat(value, family);
  const isUsername = value.trim().startsWith("@");
  const poisoned = (contacts.data ?? []).find((ct) => lookalike(value.trim(), ct.address));
  const known = (contacts.data ?? []).find((ct) => ct.address.toLowerCase() === value.trim().toLowerCase());

  const next = async () => {
    const v = value.trim();
    if (!v || formatError) return;
    if (isUsername) {
      if (mode !== "live") {
        const ct = (contacts.data ?? []).find((x) => x.username && `@${x.username}` === v.toLowerCase());
        if (!ct) return setError(`No PAYZEN identity found for ${v}`);
        patch({ to: v, toLabel: ct.name });
        return router.push("/send/amount");
      }
      setChecking(true);
      try {
        const r = await payments.resolve(v);
        const addr = r.addresses[family];
        if (!addr) return setError(`${v} has no ${family === "evm" ? "EVM" : family} receiving address on PAYZEN.`);
        setResolved({ label: r.displayName, address: addr });
        patch({ to: v, toLabel: r.displayName });
        router.push("/send/amount");
      } catch (e) {
        setError(e instanceof ApiError && e.status === 404 ? `No PAYZEN identity found for ${v}` : e instanceof ApiError ? e.message : "Couldn't check that username.");
      } finally {
        setChecking(false);
      }
      return;
    }
    patch({ to: v, toLabel: known?.name ?? null });
    router.push("/send/amount");
  };

  return (
    <Screen title="Send" footer={<Button label="Continue" onPress={next} disabled={!value.trim() || !!formatError} loading={checking} />}>
      <Steps current={2} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, marginBottom: space.lg }}>
        <AssetIcon symbol={holding.symbol} networkId={holding.networkId} size={28} />
        <Txt v="body">
          {holding.symbol} on {holding.networkName}
        </Txt>
      </View>
      <AddressInput value={value} onChange={setValue} error={error} family={family} />

      {resolved ? (
        <View style={{ flexDirection: "row", gap: 6, alignItems: "center", marginTop: space.sm }}>
          <BadgeCheck size={16} color={c.accent} />
          <Txt v="small" c="textSecondary">
            {resolved.label} · {shortAddress(resolved.address)}
          </Txt>
        </View>
      ) : null}
      {poisoned ? (
        <View style={{ marginTop: space.md }}>
          <Notice tone="danger" title="Check every character">
            {`This address starts and ends like ${poisoned.name}'s but is different. This is a common scam called address poisoning.`}
          </Notice>
        </View>
      ) : value.trim() && !formatError && !isUsername && !known ? (
        <View style={{ marginTop: space.md }}>
          <Notice tone="warning">{`First time sending to this address. Make sure it can receive ${holding.symbol} on ${holding.networkName}.`}</Notice>
        </View>
      ) : null}

      {contacts.data?.length ? (
        <View style={{ marginTop: space.xxl }}>
          <SectionHeader title="Contacts" />
          {contacts.data.map((ct) => (
            <PressScale key={ct.id} onPress={() => setValue(ct.username ? `@${ct.username}` : ct.address)} hapticOnPress="tap" accessibilityLabel={`Send to ${ct.name}`} style={{ flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md, minHeight: 56 }}>
              <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.surfaceHigh, alignItems: "center", justifyContent: "center" }}>
                <Txt v="small" weight="Manrope_700Bold">
                  {ct.name
                    .split(" ")
                    .map((p) => p[0])
                    .join("")
                    .slice(0, 2)}
                </Txt>
              </View>
              <View style={{ flex: 1 }}>
                <Txt v="body">{ct.name}</Txt>
                <Txt v="small" c="textSecondary">
                  {ct.username ? `@${ct.username}` : shortAddress(ct.address)}
                </Txt>
              </View>
            </PressScale>
          ))}
        </View>
      ) : null}
    </Screen>
  );
}
