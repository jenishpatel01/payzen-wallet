import type { Metadata } from "next";
import { MyPortfolioView } from "@/components/app/my-portfolio/my-portfolio-view";

export const metadata: Metadata = { title: "My Portfolio" };

export default function MyPortfolioPage() {
  return <MyPortfolioView />;
}
