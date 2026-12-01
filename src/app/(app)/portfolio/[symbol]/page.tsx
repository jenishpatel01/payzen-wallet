import type { Metadata } from "next";
import { AssetView } from "@/components/app/portfolio/asset-view";
import { ASSET_LIST, getAsset } from "@/lib/data/catalog";

export function generateStaticParams() {
  return ASSET_LIST.map((a) => ({ symbol: a.symbol }));
}

export async function generateMetadata({ params }: PageProps<"/portfolio/[symbol]">): Promise<Metadata> {
  const { symbol } = await params;
  return { title: getAsset(symbol.toUpperCase()).name };
}

export default async function AssetPage({ params }: PageProps<"/portfolio/[symbol]">) {
  const { symbol } = await params;
  return <AssetView symbol={symbol.toUpperCase()} />;
}
