import type { Metadata } from "next";
import { Geist_Mono, Manrope } from "next/font/google";

// The trailer uses the product's own typefaces (the mobile app's Manrope + Geist Mono).
const sans = Manrope({ variable: "--font-trailer-sans", subsets: ["latin"], display: "block", weight: ["400", "500", "600", "700", "800"] });
const mono = Geist_Mono({ variable: "--font-trailer-mono", subsets: ["latin"], display: "block", weight: ["400", "500"] });

export const metadata: Metadata = {
  title: "Trailer",
  description: "PAYZEN WALLET: a 50-second product trailer for the website and mobile app.",
  robots: { index: false, follow: false },
};

export default function TrailerLayout({ children }: LayoutProps<"/trailer">) {
  return <div className={`${sans.variable} ${mono.variable}`}>{children}</div>;
}
