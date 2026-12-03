import { useEffect, useState } from "react";
import { Redirect, useLocalSearchParams } from "expo-router";
import { pair } from "@/lib/walletconnect/client";
import { isPairingUri } from "@/lib/walletconnect/policy";
import { useApp } from "@/store/app";
import { Notice, Screen } from "@/components/ui";

/**
 * Deep link from a mobile dApp: payzen://wc?uri=<encoded wc: URI>.
 * Only pairs (no approval happens here): the connection request screen opens
 * when the app answers, and the user decides there.
 */
export default function WalletConnectDeepLink() {
  const { uri } = useLocalSearchParams<{ uri?: string }>();
  const mode = useApp((s) => s.mode);
  const [state, setState] = useState<"pairing" | "done" | "error">("pairing");
  const valid = !!uri && isPairingUri(uri);

  useEffect(() => {
    if (!valid || mode !== "live") return;
    pair(uri!)
      .then(() => setState("done"))
      .catch(() => setState("error"));
  }, [uri, valid, mode]);

  if (!valid) return <Redirect href="/walletconnect" />;
  if (mode !== "live") return <Redirect href="/welcome" />;
  if (state === "done") return <Redirect href="/walletconnect" />;
  return (
    <Screen title="Connecting" nav="close">
      {state === "error" ? <Notice tone="danger">Couldn't connect. The link may have expired: get a new one from the app.</Notice> : <Notice tone="info">Waiting for the app…</Notice>}
    </Screen>
  );
}
