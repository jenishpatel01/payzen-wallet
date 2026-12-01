import type { Metadata, Viewport } from "next";
import { Outfit } from "next/font/google";
import { Providers } from "@/components/providers";
import { introBootScript } from "@/lib/intro";
import "./globals.css";

// Outfit (variable, 100-900) is the one typeface for the whole site: words, figures, addresses and hashes.
// Token wiring (--font-sans / --font-display / --font-mono) lives in globals.css.
const outfit = Outfit({ variable: "--font-outfit", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: {
    default: "PAYZEN WALLET · Your Money. Your Control.",
    template: "%s · PAYZEN WALLET",
  },
  description:
    "PAYZEN WALLET is a self-custody crypto wallet and payments platform: manage digital assets, pay with one identity, and understand every transaction before you approve it.",
  applicationName: "PAYZEN WALLET",
  icons: { icon: "/payzen-mark.svg" },
};

export const viewport: Viewport = {
  themeColor: "#F5F7F6",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${outfit.variable} antialiased`}
      // data-intro is set by the boot script before hydration.
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: introBootScript }} />
      </head>
      <body className="min-h-dvh">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
