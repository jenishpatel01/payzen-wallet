import type { Metadata } from "next";
import { ContentPage } from "@/components/site/content-page";

export const metadata: Metadata = { title: "Terms of Service" };

export default function Page() {
  return (
    <ContentPage eyebrow="Legal" title="Terms of Service" intro="A plain-language outline of the terms PAYZEN WALLET will be offered under.">
      <p className="rounded-2xl bg-warning/10 p-4 text-[14px]">
        Placeholder summary for the demo build. This is not a binding legal document and must be replaced with counsel-reviewed text before launch.
      </p>
      <section>
        <h2>Self-custody</h2>
        <p className="mt-2">{"PAYZEN is non-custodial software. You alone control your keys and recovery phrase, and you're responsible for keeping them safe. PAYZEN can't reverse transactions or recover lost phrases."}</p>
      </section>
      <section>
        <h2>Third-party services</h2>
        <p className="mt-2">{"Swaps, bridges and connected apps are provided by third parties. Their fees, availability and risks are shown before you confirm, and they're governed by their own terms."}</p>
      </section>
      <section>
        <h2>No financial advice</h2>
        <p className="mt-2">{"Copilot explanations, insights and market data are informational and are not investment, legal or tax advice."}</p>
      </section>
    </ContentPage>
  );
}
