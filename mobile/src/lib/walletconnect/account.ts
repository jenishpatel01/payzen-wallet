import { useQuery } from "@tanstack/react-query";
import { useWallets } from "@/data/hooks";
import { hasPhrase } from "@/lib/wallet/keyring";
import { useApp } from "@/store/app";

/** The EVM account WalletConnect shares: the active wallet's, and only if its keys are on this phone. */
export function usePhoneEvmAccount() {
  const mode = useApp((s) => s.mode);
  const activeId = useApp((s) => s.activeWalletId);
  const wallets = useWallets();
  const w = wallets.data?.find((x) => x.id === activeId) ?? wallets.data?.find((x) => x.kind.startsWith("SELF_CUSTODY"));
  const acc = w?.accounts.find((a) => a.family === "evm");
  const local = useQuery({ queryKey: ["live", "on-phone", w?.id], queryFn: () => hasPhrase(w!.id), enabled: mode === "live" && !!w });
  return {
    loading: wallets.isLoading || local.isLoading,
    account: w && acc && local.data ? { walletId: w.id, walletName: w.name, accountId: acc.id, address: acc.address } : null,
  };
}
