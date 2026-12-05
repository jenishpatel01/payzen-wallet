import type { Metadata } from "next";
import { MemesView } from "@/components/markets/memes-view";

export const metadata: Metadata = { title: "Meme coins" };

export default function MemesPage() {
  return <MemesView />;
}
