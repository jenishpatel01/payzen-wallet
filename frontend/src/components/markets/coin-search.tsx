"use client";

import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

/** Search box for the catalogue (name, ticker or id). Filtering happens in the parent. */
export function CoinSearch({ value, onChange, className, placeholder = "Search 50 assets by name or ticker" }: { value: string; onChange: (v: string) => void; className?: string; placeholder?: string }) {
  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-ink-muted" aria-hidden />
      <Input type="search" aria-label="Search cryptocurrencies" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="h-11 pl-11 pr-10 [&::-webkit-search-cancel-button]:hidden" autoComplete="off" spellCheck={false} />
      {value && (
        <button type="button" onClick={() => onChange("")} aria-label="Clear search" className="absolute right-2.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full text-ink-muted hover:bg-ink/[0.06] hover:text-ink">
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
