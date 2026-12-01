import type { Metadata } from "next";
import { ContentPage } from "@/components/site/content-page";

export const metadata: Metadata = { title: "Privacy Policy" };

export default function Page() {
  return (
    <ContentPage eyebrow="Legal" title="Privacy Policy" intro="An outline of how PAYZEN WALLET will handle personal data.">
      <p className="rounded-2xl bg-warning/10 p-4 text-[14px]">
        Placeholder summary for the demo build. This is not a binding legal document and must be replaced with counsel-reviewed text before launch.
      </p>
      <section>
        <h2>What stays on your device</h2>
        <p className="mt-2">{"Private keys, recovery phrases and PINs never leave your device and are never sent to PAYZEN."}</p>
      </section>
      <section>
        <h2>What PAYZEN processes</h2>
        <p className="mt-2">{"Account email, notification preferences and, if you opt in, anonymous usage data. Public blockchain data (addresses and transactions) is read to show balances and history."}</p>
      </section>
      <section>
        <h2>Your choices</h2>
        <p className="mt-2">{"Usage analytics are off by default. You can export your activity as CSV at any time and request deletion of your account data."}</p>
      </section>
    </ContentPage>
  );
}
