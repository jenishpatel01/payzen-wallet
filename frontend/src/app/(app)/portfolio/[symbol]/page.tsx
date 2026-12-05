import type { Metadata } from "next";
import { AssetView } from "@/components/app/portfolio/asset-view";
import { LiveAssetView } from "@/components/app/portfolio/live-asset-view";
import { BACKEND_ENABLED } from "@/lib/api/client";
import { ASSET_LIST, getAsset } from "@/lib/data/catalog";

export function generateStaticParams() {
  return ASSET_LIST.map((a) => ({ symbol: a.symbol }));
}

export async function generateMetadata({ params }: PageProps<"/portfolio/[symbol]">): Promise<Metadata> {
  const { symbol } = await params;
  return { title: BACKEND_ENABLED ? symbol.toUpperCase() : getAsset(symbol.toUpperCase()).name };
}

export default async function AssetPage({ params }: PageProps<"/portfolio/[symbol]">) {
  const { symbol } = await params;
  return BACKEND_ENABLED ? <LiveAssetView symbol={symbol.toUpperCase()} /> : <AssetView symbol={symbol.toUpperCase()} />;
}
