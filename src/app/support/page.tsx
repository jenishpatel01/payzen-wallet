import type { Metadata } from "next";
import Link from "next/link";
import { ContentPage } from "@/components/site/content-page";

export const metadata: Metadata = { title: "Support" };

const TOPICS = [
  { title: "I sent funds on the wrong network", body: "Funds sent on an unsupported network can't be reversed by PAYZEN. Check the Receive screen's network warning before sharing an address. If you control the destination wallet, you may be able to recover funds by importing it into a wallet that supports that network." },
  { title: "A transaction is stuck as pending", body: "Pending usually means the fee was low for current network demand. Open the transaction in Activity and ask Copilot to explain it. On EVM networks you can retry with a faster fee." },
  { title: "I lost my phone", body: "Install PAYZEN on a new device and restore with your recovery phrase. Then end the old session in Security → Devices." },
  { title: "I think someone has my recovery phrase", body: "Create a new wallet immediately and move your funds to it. A compromised phrase can't be changed or locked." },
];

export default function SupportPage() {
  return (
    <ContentPage eyebrow="Support" title="How can we help?" intro="Answers to the most common wallet questions. PAYZEN support will never ask for your recovery phrase, PIN or private keys.">
      {TOPICS.map((t) => (
        <section key={t.title}>
          <h2>{t.title}</h2>
          <p className="mt-2">{t.body}</p>
        </section>
      ))}
      <section className="rounded-[1.75rem] bg-mist p-6">
        <h2>Still stuck?</h2>
        <p className="mt-2">
          In the app, <Link href="/copilot" className="font-medium text-ink underline underline-offset-2">Transaction Copilot</Link> can explain any transaction, fee or approval. Live human support will be added when PAYZEN launches.
        </p>
      </section>
    </ContentPage>
  );
}
