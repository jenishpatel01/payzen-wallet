/**
 * Founder of PAYZEN: public profiles shown as individual cards in the website
 * footer. Each channel has its own card (own photo, handle, text and action),
 * so nothing is repeated across cards. Leave a handle empty to hide that card.
 */
export const FOUNDER = {
  name: "Jenish Patel",
  initials: "JP",
  x: "Forex_with_jen",
  linkedin: "jenishxpatel",
  instagram: "jeniipatelll",
  github: "jenishpatel01",
  email: "jenishgajera8@gmail.com",
} as const;

export type FounderChannel = "x" | "linkedin" | "instagram" | "email";

export interface FounderCard {
  key: FounderChannel;
  /** Button label in the footer */
  label: string;
  /** Caption under the name, e.g. the handle */
  caption: string;
  /** Text under the caption: specific to this channel */
  description: string;
  /** Profile URL (mailto for email) */
  href: string;
  /** Shown as the link line on the card */
  linkText: string;
  actionLabel: string;
  /** Photo saved from that account. Missing means initials are shown. */
  avatar?: string;
  badgeLabel: string;
}

/** Only channels that have a real value are returned. */
export function founderCards(): FounderCard[] {
  const out: FounderCard[] = [];
  if (FOUNDER.x)
    out.push({
      key: "x",
      label: "X",
      caption: `@${FOUNDER.x}`,
      description: "Founder of PAYZEN WALLET. Follow along on X.",
      href: `https://x.com/${FOUNDER.x}`,
      linkText: `x.com/${FOUNDER.x}`,
      actionLabel: "Follow on X",
      avatar: "/founder/jen.jpg",
      badgeLabel: "Founder of PAYZEN on X",
    });
  if (FOUNDER.linkedin)
    out.push({
      key: "linkedin",
      label: "LinkedIn",
      caption: `in/${FOUNDER.linkedin}`,
      description: "Founder of PAYZEN WALLET. Computer science student and freelance UI/UX and web developer.",
      href: `https://www.linkedin.com/in/${FOUNDER.linkedin}`,
      linkText: `linkedin.com/in/${FOUNDER.linkedin}`,
      actionLabel: "Connect",
      avatar: "/founder/linkedin.jpg",
      badgeLabel: "Founder of PAYZEN on LinkedIn",
    });
  if (FOUNDER.instagram)
    out.push({
      key: "instagram",
      label: "Instagram",
      caption: `@${FOUNDER.instagram}`,
      description: "Founder of PAYZEN WALLET. Follow along on Instagram.",
      href: `https://www.instagram.com/${FOUNDER.instagram}`,
      linkText: `instagram.com/${FOUNDER.instagram}`,
      actionLabel: "Follow",
      avatar: "/founder/instagram.jpg",
      badgeLabel: "Founder of PAYZEN on Instagram",
    });
  if (FOUNDER.email)
    out.push({
      key: "email",
      label: "Email",
      caption: FOUNDER.email,
      description: "Questions about PAYZEN, feedback or ideas? Write to me directly.",
      href: `mailto:${FOUNDER.email}`,
      linkText: FOUNDER.email,
      actionLabel: "Send email",
      // No public Google photo is available for this address, so it reuses the Instagram photo.
      avatar: "/founder/instagram.jpg",
      badgeLabel: "Founder of PAYZEN",
    });
  return out;
}
