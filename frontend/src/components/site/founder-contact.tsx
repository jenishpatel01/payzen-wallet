"use client";
import { RippleButton } from "@/components/ui/ripple-button";

import { useState, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { ProfileCard } from "@/components/ui/profile-card";
import { Sheet } from "@/components/ui/sheet";
import { InstagramIcon, LinkedinIcon, MailIcon, XIcon } from "@/components/brand/social-icons";
import { FOUNDER, founderCards, type FounderChannel } from "@/lib/founder";

const ICONS: Record<FounderChannel, ReactNode> = {
  x: <XIcon />,
  linkedin: <LinkedinIcon />,
  instagram: <InstagramIcon />,
  email: <MailIcon />,
};

/**
 * Footer contact row. Each channel opens its own card: that account's photo,
 * handle, text and one action (follow / connect / send email).
 */
export function FounderContact() {
  const [active, setActive] = useState<FounderChannel | null>(null);
  const cards = founderCards();
  const card = cards.find((c) => c.key === active);

  return (
    <>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-5 border-b border-white/10 pb-6 sm:flex sm:flex-wrap sm:items-center sm:justify-between">
        {cards.map((c) => (
          <li key={c.key}>
            <RippleButton
              type="button"
              onClick={() => setActive(c.key)}
              aria-haspopup="dialog"
              aria-label={`${c.label}: open the founder's ${c.label} card`}
              className="group inline-flex items-center gap-2 text-[16px] font-medium tracking-snug text-paper transition-colors hover:text-mint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald"
            >
              <span className="grid size-8 place-items-center rounded-full bg-silver/85 text-obsidian transition-colors group-hover:bg-mint [&_svg]:size-4">{ICONS[c.key]}</span>
              {c.label}
              <ArrowUpRight className="size-3.5 opacity-70 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden />
            </RippleButton>
          </li>
        ))}
      </ul>

      <Sheet
        open={!!card}
        onClose={() => setActive(null)}
        bare
        title={card ? `${FOUNDER.name} on ${card.label}` : "Founder"}
        description="Founder profile card."
      >
        {card && (
          <ProfileCard
            key={card.key}
            name={FOUNDER.name}
            username={card.caption}
            description={card.description}
            initials={FOUNDER.initials}
            avatarSrc={card.avatar}
            badgeLabel={card.badgeLabel}
            website={card.key === "email" ? undefined : card.linkText}
            actionLabel={card.actionLabel}
            actionHref={card.href}
            actionIcon={ICONS[card.key]}
            coverIcon={ICONS[card.key]}
            className="max-w-none"
          />
        )}
      </Sheet>
    </>
  );
}
