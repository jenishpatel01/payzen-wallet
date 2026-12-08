import { useMarket } from "@/data/hooks";
import { Screen } from "@/components/ui";
import { MarketList } from "@/components/wallet";

/** The tab bar's search button: find any listed coin and open its page. */
export default function Search() {
  const market = useMarket(true);
  return (
    <Screen nav="none" title="Search" tabRoot refreshing={market.isRefetching} onRefresh={() => market.refetch()}>
      <MarketList query={market} />
    </Screen>
  );
}
