"use client";
import { MotionRippleAnchor, MotionRippleButton, RippleAnchor } from "@/components/ui/ripple-button";

import React from "react";
import { ArrowUpRight, Check } from "lucide-react";
import { useSafeReducedMotion } from "@/hooks/use-hydrated";
import { cn } from "@/lib/utils";

/**
 * EasyUI Profile Card, adapted for PAYZEN.
 *
 * A painted cover panel with a primary action, and a detail panel with avatar,
 * name, description, optional stats, an outbound website link and a row of
 * social links. Motion is limited to a spring tap on the action and a soft
 * lift on the avatar, and is skipped under reduced motion.
 *
 * PAYZEN changes from the original: emerald cover art, a "founder" badge in
 * place of the blue verification star, `followers`/`posts` are optional (nothing
 * is shown when omitted, so no counts are invented), and a `links` row replaces
 * the single X button.
 */
export interface ProfileCardLink {
  key: string;
  label: string;
  /** Short text shown beside the icon, e.g. "@handle" */
  handle?: string;
  href: string;
  icon: React.ReactNode;
}

export interface ProfileCardProps extends React.HTMLAttributes<HTMLElement> {
  /** Display name shown in the detail panel header. */
  name?: string;
  /** Handle or role rendered as the small caption under the name. */
  username?: string;
  /** Biographical text shown under the name. */
  description?: string;
  /** Pre-formatted follower count (e.g. "24,3K"). Hidden when omitted. */
  followers?: string;
  /** Pre-formatted post count (e.g. "72"). Hidden when omitted. */
  posts?: string;
  /** Website, with or without scheme (e.g. "jether.com"). https:// is added when missing. */
  website?: string;
  /** Label for the primary action button. */
  actionLabel?: string;
  /** Click handler for the action button. */
  onAction?: () => void;
  /** Makes the action a link (opens in a new tab unless mailto). */
  actionHref?: string;
  /** Icon shown before the action label. */
  actionIcon?: React.ReactNode;
  /** Icon chip shown at the top-left of the cover. */
  coverIcon?: React.ReactNode;
  /** Two-letter fallback shown in the avatar. */
  initials?: string;
  /** Optional photo. Falls back to the initials. */
  avatarSrc?: string;
  /** Replaces the Followers / Posts stats with custom ones. */
  stats?: { value: string; label: string }[];
  /** Small accessible label for the badge beside the name. */
  badgeLabel?: string;
  /** Social / contact links. */
  links?: ProfileCardLink[];
  className?: string;
}

const RADIUS = "rounded-[40px]";
const MOBILE_RADIUS = "sm:rounded-[30px]";

const actionClass = cn(
  "inline-flex h-[36px] min-w-[112px] items-center justify-center gap-2 rounded-full bg-[#D6F7E9] px-5",
  "text-[15px] font-semibold tracking-snug text-[#101313]",
  "transition-[transform,filter] duration-150 ease-out",
  "hover:scale-[1.025] hover:brightness-[1.03]",
  "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald/40",
  "max-sm:h-[32px] max-sm:min-w-[88px] max-sm:px-4 max-sm:text-[13px]",
);

function toUrl(site: string) {
  return /^https?:\/\//i.test(site) ? site : `https://${site}`;
}

function CoverArtwork() {
  return (
    <div aria-hidden="true" className="absolute inset-0 overflow-hidden bg-[#050807]">
      <div className="absolute -left-[170px] -top-[150px] h-[340px] w-[760px] rounded-full bg-[radial-gradient(ellipse_at_55%_60%,#3fe0a8_0%,#0f7a57_28%,#08251c_57%,#030605_78%)]" />
      <div className="absolute -left-[220px] -top-[155px] h-[300px] w-[880px] rounded-[50%] bg-[#050807] [transform:rotate(-16deg)]" />
      <div className="absolute -left-[55px] top-[120px] h-[220px] w-[720px] rounded-[50%] bg-[radial-gradient(ellipse_at_45%_35%,#2fcf98_0%,#0d5b43_34%,#06170f_62%,#000_82%)]" />
      <div className="absolute -left-[110px] top-[100px] h-[140px] w-[820px] rounded-[50%] bg-[#050807] [transform:rotate(-4deg)]" />
      <div className="absolute -left-[65px] top-[160px] h-[170px] w-[760px] rounded-[50%] bg-[radial-gradient(ellipse_at_48%_0%,#5eeab9_0%,#118862_35%,#08211a_66%,#030605_88%)]" />
      <div className="absolute -right-[180px] -bottom-[90px] h-[240px] w-[520px] rounded-full bg-[radial-gradient(circle,#07140f_0%,#030605_55%,#000_78%)] opacity-90" />
    </div>
  );
}

export const ProfileCard: React.FC<ProfileCardProps> = ({
  name = "Suraj",
  username = "@surajmaurya_m",
  description = "Building EasyUI. Engineer.",
  followers,
  posts,
  website,
  actionLabel = "Follow",
  onAction,
  actionHref,
  actionIcon,
  coverIcon,
  initials,
  avatarSrc,
  stats,
  badgeLabel = "Verified",
  links,
  className,
  ...props
}) => {
  const reduced = useSafeReducedMotion();
  const shownStats =
    stats ??
    [
      followers ? { value: followers, label: "Followers" } : null,
      posts ? { value: posts, label: "Posts" } : null,
    ].filter((s): s is { value: string; label: string } => !!s);
  const siteLabel = website?.replace(/^https?:\/\//i, "").replace(/\/$/, "");
  const fallback = initials ?? name.split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();

  return (
    <article
      className={cn(
        "relative mx-auto w-full max-w-[586px] overflow-hidden text-white",
        RADIUS,
        MOBILE_RADIUS,
        "bg-[#050807] shadow-[0_18px_45px_rgba(0,0,0,0.28)] ring-1 ring-white/10",
        className,
      )}
      {...props}
    >
      {/* ============== Cover ============== */}
      <div className="relative h-[260px] w-full max-sm:h-[180px]">
        <CoverArtwork />
        {coverIcon && (
          <span
            aria-hidden
            className="absolute left-[24px] top-[22px] grid size-11 place-items-center rounded-2xl bg-white/10 text-white ring-1 ring-white/15 backdrop-blur max-sm:left-[16px] max-sm:top-[16px] [&_svg]:size-[22px]"
          >
            {coverIcon}
          </span>
        )}
        <div className="absolute bottom-[20px] right-[24px] flex items-center gap-[10px] max-sm:bottom-[14px] max-sm:right-[16px]">
          {actionHref ? (
            <MotionRippleAnchor
              href={actionHref}
              {...(/^https?:/i.test(actionHref) ? { target: "_blank", rel: "noreferrer noopener" } : {})}
              aria-label={/^https?:/i.test(actionHref) ? `${actionLabel} (opens in a new tab)` : actionLabel}
              whileTap={reduced ? undefined : { scale: 0.97 }}
              className={actionClass}
            >
              {actionIcon && <span className="grid size-[16px] place-items-center [&_svg]:size-[16px]">{actionIcon}</span>}
              {actionLabel}
            </MotionRippleAnchor>
          ) : (
            <MotionRippleButton
              type="button"
              onClick={onAction}
              aria-label={actionLabel}
              whileTap={reduced ? undefined : { scale: 0.97 }}
              className={actionClass}
            >
              {actionIcon && <span className="grid size-[16px] place-items-center [&_svg]:size-[16px]">{actionIcon}</span>}
              {actionLabel}
            </MotionRippleButton>
          )}
        </div>
      </div>

      {/* ============== Details ============== */}
      <div className="relative bg-[#030504] px-[41px] pb-[28px] pt-[78px] max-sm:px-[27px] max-sm:pb-[24px] max-sm:pt-[64px]">
        <div
          className={cn(
            "absolute left-[38px] top-[-58px] flex h-[110px] w-[110px] items-center justify-center",
            "overflow-hidden rounded-[28px] border-[5px] border-[#030504] bg-[linear-gradient(145deg,#3fe0a8,#0f7a57)]",
            "transition-transform duration-200 ease-out hover:-translate-y-[3px]",
            "max-sm:left-[25px] max-sm:top-[-46px] max-sm:h-[92px] max-sm:w-[92px] max-sm:rounded-[23px]",
          )}
        >
          {avatarSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatarSrc} alt={name} className="size-full object-cover" />
          ) : (
            <span aria-hidden className="text-[38px] font-semibold tracking-display text-[#031a12] max-sm:text-[32px]">
              {fallback}
            </span>
          )}
        </div>

        <div className="flex items-center gap-[9px]">
          <h2 className="m-0 text-[30px] font-normal leading-none tracking-display text-white max-sm:text-[24px]">{name}</h2>
          <span
            role="img"
            aria-label={badgeLabel}
            title={badgeLabel}
            className="grid size-[22px] place-items-center rounded-full bg-emerald text-[#031a12]"
          >
            <Check className="size-3.5" strokeWidth={3} aria-hidden />
          </span>
        </div>

        <p className="mt-[7px] text-[16px] leading-none tracking-snug text-[#7d8a85] max-sm:text-[13px]">{username}</p>

        <p className="mt-[18px] max-w-[500px] text-[15px] leading-[1.35] tracking-snug text-[#98a39e] max-sm:text-[13px]">{description}</p>

        {shownStats.length > 0 && (
          <div className="mt-[18px] flex flex-wrap items-center gap-x-[22px] gap-y-2 text-[15px] leading-none tracking-snug max-sm:text-[13px]">
            {shownStats.map((s) => (
              <span key={s.label}>
                <strong className="font-medium text-white">{s.value}</strong> <span className="text-[#76827d]">{s.label}</span>
              </span>
            ))}
          </div>
        )}

        {website && siteLabel && (
          <a
            href={toUrl(website)}
            target="_blank"
            rel="noreferrer noopener"
            aria-label={`Visit ${siteLabel} (opens in a new tab)`}
            className={cn(
              "mt-[18px] flex w-fit items-center gap-[6px]",
              "text-[15px] font-medium tracking-snug text-emerald",
              "transition-opacity duration-150 ease-out hover:opacity-75",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald focus-visible:ring-offset-2 focus-visible:ring-offset-black",
              "max-sm:text-[13px]",
            )}
          >
            <ArrowUpRight className="size-4" aria-hidden />
            {siteLabel}
          </a>
        )}

        {links && links.length > 0 && (
          <ul className="mt-[22px] flex flex-wrap gap-2 border-t border-white/10 pt-[20px]">
            {links.map((l) => {
              const external = /^https?:/i.test(l.href);
              return (
                <li key={l.key}>
                  <RippleAnchor
                    href={l.href}
                    {...(external ? { target: "_blank", rel: "noreferrer noopener" } : {})}
                    aria-label={external ? `${l.label}${l.handle ? `, ${l.handle}` : ""} (opens in a new tab)` : `${l.label}${l.handle ? `, ${l.handle}` : ""}`}
                    title={l.handle ?? l.label}
                    className={cn(
                      "inline-flex h-10 items-center gap-2 rounded-full bg-white/[0.06] px-3.5 text-[13px] font-medium text-[#c7d0cc] ring-1 ring-white/10",
                      "transition-colors duration-150 hover:bg-emerald/15 hover:text-white hover:ring-emerald/40",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald",
                    )}
                  >
                    <span className="grid size-[18px] place-items-center [&_svg]:size-[18px]">{l.icon}</span>
                    {l.label}
                  </RippleAnchor>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </article>
  );
};

export default ProfileCard;
