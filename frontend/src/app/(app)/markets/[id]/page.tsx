import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CoinDetail } from "@/components/markets/coin-detail";
import { CATALOGUE_IDS, getCoin } from "@/lib/market/catalog";

export function generateStaticParams() {
  return CATALOGUE_IDS.map((id) => ({ id }));
}

export async function generateMetadata({ params }: PageProps<"/markets/[id]">): Promise<Metadata> {
  const { id } = await params;
  const coin = getCoin(id);
  return { title: coin ? `${coin.name} price` : "Asset not found" };
}

export default async function CoinPage({ params }: PageProps<"/markets/[id]">) {
  const { id } = await params;
  if (!getCoin(id)) notFound();
  return <CoinDetail id={id} />;
}
