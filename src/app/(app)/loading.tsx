import { PayzenMark } from "@/components/brand/payzen-mark";

/** Route loading state inside the app shell: a calm branded skeleton (no full logo replay). */
export default function AppLoading() {
  return (
    <div role="status" aria-label="Loading" className="space-y-4">
      <div className="flex items-center gap-3">
        <PayzenMark className="size-6 animate-pulse" />
        <div className="pz-skeleton h-7 w-48 rounded-full" />
      </div>
      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <div className="pz-skeleton h-80 rounded-[var(--radius-card)]" />
        <div className="pz-skeleton h-80 rounded-[var(--radius-card)]" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="pz-skeleton h-48 rounded-[var(--radius-card)]" />
        ))}
      </div>
    </div>
  );
}
