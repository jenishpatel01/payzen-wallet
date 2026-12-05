import { ScrollText } from "@/components/motion/scroll-text";
import { Reveal } from "@/components/motion/reveal";
import { SectionLabel } from "./section-label";
import { cn } from "@/lib/utils";

/** Template section header: eyebrow pill, 72px Outfit heading (word reveal), 18px sub. */
export function SectionHeading({
  index,
  label,
  title,
  sub,
  className,
  tone = "light",
}: {
  index?: string;
  label: string;
  title: string;
  sub?: string;
  className?: string;
  tone?: "light" | "dark";
}) {
  return (
    <div className={cn("mx-auto flex max-w-3xl flex-col items-center text-center", className)}>
      <Reveal distance={12}>
        <SectionLabel index={index} label={label} tone={tone} />
      </Reveal>
      <ScrollText
        as="h2"
        by="word"
        text={title}
        dimOpacity={0.22}
        offset={["start 0.9", "end 0.6"]}
        className={cn(
          "mt-5 text-[clamp(2.5rem,5.4vw,4.5rem)] font-medium leading-[1.08] tracking-display",
          tone === "light" ? "text-ink" : "text-paper",
        )}
      />
      {sub && (
        <Reveal delay={0.1} distance={16}>
          <p className={cn("mt-5 max-w-xl text-pretty text-[clamp(1rem,1.3vw,1.125rem)] leading-[1.35] tracking-snug", tone === "light" ? "text-ink-soft" : "text-silver")}>
            {sub}
          </p>
        </Reveal>
      )}
    </div>
  );
}
