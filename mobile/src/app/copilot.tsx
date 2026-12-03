import { useState } from "react";
import { View } from "react-native";
import { useMutation } from "@tanstack/react-query";
import { BadgeCheck, CircleHelp, FileCode2, ShieldAlert, Sparkles } from "lucide-react-native";
import { errorMessage } from "@/lib/api/client";
import { copilot } from "@/lib/api/endpoints";
import type { CopilotAnalysis } from "@/lib/api/types";
import { useApp } from "@/store/app";
import { space, useTheme } from "@/theme";
import { familyOfNetwork } from "@/lib/recipient";
import { Button, Card, Field, Notice, Screen, Txt } from "@/components/ui";
import { AssetIcon, AssetSelectorSheet, CopilotPanel, SelectorField, checkRecipientFormat } from "@/components/wallet";
import { useOverview } from "@/data/hooks";
import type { Holding } from "@/data/types";

/** DEVELOPMENT FIXTURE (preview only): shows the Copilot output format. */
const SAMPLE: CopilotAnalysis = {
  transactionSummary: "Allow 0x9a3C…1F77 to spend an unlimited amount of this token from your wallet.",
  action: "token_approval",
  network: { id: "arbitrum", name: "Arbitrum One", isTestnet: false },
  destination: { address: "0x9a3C5e71d0B24f8E6a1c7D3b5F2e09A4c8B61F77", isContract: false, label: null, knownContact: false, ownAccount: false, previouslyPaid: false },
  asset: null,
  amount: null,
  estimatedFee: null,
  requestedPermissions: [{ kind: "erc20_allowance", token: "0x912CE59144191C1204E64559FE8253a0e49E6548", spender: "0x9a3C5e71d0B24f8E6a1c7D3b5F2e09A4c8B61F77", amount: "unlimited", unlimited: true }],
  riskIndicators: [
    { code: "UNLIMITED_APPROVAL", severity: "high", basis: "verified", message: "Grants an unlimited allowance: the spender can move all of this token, now and later, until revoked." },
    { code: "APPROVAL_TO_EOA", severity: "high", basis: "heuristic", message: "The spender is a regular wallet, not a contract. Legitimate apps almost always use contracts." },
  ],
  riskLevel: "high",
  warnings: [],
  limitations: ["Sample analysis (preview).", "This analysis can miss risks."],
  analysisTimestamp: new Date().toISOString(),
};

/** Transaction Copilot: explain a transfer or contract call before you sign it. Never signs. */
export default function Copilot() {
  const { c } = useTheme();
  const mode = useApp((s) => s.mode);
  const overview = useOverview();
  const [h, setH] = useState<Holding | null>(null);
  const [picker, setPicker] = useState(false);
  const [to, setTo] = useState("");
  const [data, setData] = useState("");
  const [amount, setAmount] = useState("");
  const analyze = useMutation({
    mutationFn: async () => {
      if (mode !== "live") return SAMPLE;
      if (!h) throw new Error("Choose an account and network");
      return copilot.analyze({ networkId: h.networkId, accountId: h.accountId, to: to.trim(), assetId: h.assetId ?? undefined, amount: amount || undefined, data: data.trim() || undefined });
    },
  });
  const family = h ? familyOfNetwork(h.networkId) : "evm";
  const toError = to ? checkRecipientFormat(to, family) : null;

  return (
    <Screen title="Transaction Copilot">
      <View style={{ alignItems: "center", gap: space.sm, marginBottom: space.xl }}>
        <Sparkles size={28} color={c.accent} />
        <Txt v="title2" center>
          Understand it before you sign
        </Txt>
        <Txt v="small" c="textSecondary" center style={{ maxWidth: 320 }}>
          Paste a destination or contract call. Copilot decodes it, checks the chain and your history, and lists what to watch for.
        </Txt>
      </View>

      <Card style={{ gap: space.lg }}>
        <SelectorField label="From account and network" value={h ? `${h.networkName} · ${h.symbol}` : undefined} left={h ? <AssetIcon symbol={h.symbol} networkId={h.networkId} size={26} /> : null} onPress={() => setPicker(true)} placeholder="Choose" />
        <Field label="Destination or contract" value={to} onChangeText={setTo} placeholder="0x… address" autoCapitalize="none" autoCorrect={false} mono error={toError} />
        <Field label="Amount (optional)" value={amount} onChangeText={setAmount} placeholder={h ? `In ${h.symbol}` : "0.0"} keyboardType="decimal-pad" />
        <Field label="Call data (optional)" value={data} onChangeText={setData} placeholder="0x095ea7b3…" autoCapitalize="none" autoCorrect={false} mono multiline numberOfLines={3} style={{ minHeight: 70, textAlignVertical: "top" }} hint="From a dApp's request, to decode approvals and permits." />
        <Button label={mode === "live" ? "Analyze" : "Show sample analysis"} icon={<Sparkles size={16} color={c.onAccent} />} onPress={() => analyze.mutate()} loading={analyze.isPending} disabled={mode === "live" && (!h || !to || !!toError)} />
      </Card>

      {analyze.error ? (
        <View style={{ marginTop: space.lg }}>
          <Notice tone="danger">{errorMessage(analyze.error, (analyze.error as Error).message)}</Notice>
        </View>
      ) : null}
      {analyze.data ? (
        <View style={{ marginTop: space.lg, gap: space.sm }}>
          {mode !== "live" ? <Notice tone="warning">Sample analysis (preview). Sign in to analyze real transactions.</Notice> : null}
          <CopilotPanel a={analyze.data} />
        </View>
      ) : null}

      <View style={{ marginTop: space.xxl, gap: space.md }}>
        <Txt v="micro" c="textTertiary">
          WHAT COPILOT CHECKS
        </Txt>
        {[
          { I: BadgeCheck, t: "Verified facts", d: "Decoded calldata, whether the destination is a contract, and your own contacts and history." },
          { I: ShieldAlert, t: "Permissions", d: "Token approvals, unlimited allowances, NFT operator approvals and permits." },
          { I: CircleHelp, t: "Heuristics", d: "Patterns such as lookalike addresses, approvals to regular wallets, or sending most of a balance. Labelled as heuristics." },
          { I: FileCode2, t: "Limits", d: "Copilot can miss risks and never says a transaction is safe. It never signs or sends anything." },
        ].map(({ I, t, d }) => (
          <View key={t} style={{ flexDirection: "row", gap: space.md }}>
            <I size={18} color={c.textSecondary} style={{ marginTop: 2 }} />
            <View style={{ flex: 1 }}>
              <Txt v="body">{t}</Txt>
              <Txt v="small" c="textSecondary">
                {d}
              </Txt>
            </View>
          </View>
        ))}
      </View>

      <AssetSelectorSheet visible={picker} onClose={() => setPicker(false)} holdings={overview.data?.holdings ?? []} selectedKey={h?.key} onSelect={setH} title="Account and network" />
    </Screen>
  );
}
