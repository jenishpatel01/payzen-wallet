import { IntroProvider } from "@/components/site/intro";
import { SiteNav } from "@/components/site/site-nav";
import { Hero } from "@/components/site/hero";
import { CapabilitiesSection, IntroSection, WhySection } from "@/components/site/sections-intro";
import { AssetBeamSection } from "@/components/site/asset-beam-section";
import { EcosystemSection, NetworksSection, ProcessSection } from "@/components/site/sections-product";
import { AppScreensSection, ClosingSection, FaqSection, ProtectionSection, ScenariosSection } from "@/components/site/sections-closing";

export default function HomePage() {
  return (
    <IntroProvider>
      <SiteNav />
      <main>
        <Hero />
        <IntroSection />
        <WhySection />
        <CapabilitiesSection />
        <AssetBeamSection />
        <ProcessSection />
        <EcosystemSection />
        <NetworksSection />
        <ScenariosSection />
        <ProtectionSection />
        <AppScreensSection />
        <FaqSection />
      </main>
      <ClosingSection />
    </IntroProvider>
  );
}
