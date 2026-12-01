import { cn } from "@/lib/utils";

/** Template section eyebrow: "001 • WHO WE ARE" */
export function SectionLabel({ index, label, className, tone = "light" }: { index?: string; label: string; className?: string; tone?: "light" | "dark" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium uppercase tracking-eyebrow",
        tone === "light" ? "bg-card text-ink shadow-[0_1px_2px_rgb(16_19_19/0.06)]" : "bg-white/10 text-paper",
        className,
      )}
    >
      {index && <span className={tone === "light" ? "text-ink/40" : "text-paper/45"}>{index}</span>}
      <span className="size-1 rounded-full bg-emerald" aria-hidden />
      {label}
    </span>
  );
}
