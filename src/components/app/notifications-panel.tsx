"use client";
import { RippleLink } from "@/components/ui/ripple-button";

import { ArrowLeftRight, BellRing, CircleDollarSign, LineChart, ShieldAlert } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/primitives";
import { useWallet } from "@/lib/store/wallet";
import { timeAgo } from "@/lib/format";
import type { Notification } from "@/lib/types";
import { cn } from "@/lib/utils";

const ICON: Record<Notification["kind"], typeof BellRing> = {
  transaction: ArrowLeftRight,
  security: ShieldAlert,
  payment: CircleDollarSign,
  market: LineChart,
  system: BellRing,
};

const HREF: Record<Notification["kind"], string> = {
  transaction: "/activity",
  security: "/security",
  payment: "/payments",
  market: "/portfolio",
  system: "/settings",
};

export function NotificationList({ onNavigate }: { onNavigate?: () => void }) {
  const notifications = useWallet((s) => s.notifications);
  const markRead = useWallet((s) => s.markNotificationRead);
  if (notifications.length === 0) return <EmptyState title="You're all caught up" body="New activity and alerts will appear here." />;
  return (
    <ul className="space-y-2">
      {notifications.map((n) => {
        const Icon = ICON[n.kind];
        return (
          <li key={n.id}>
            <RippleLink
              href={HREF[n.kind]}
              onClick={() => {
                markRead(n.id);
                onNavigate?.();
              }}
              className={cn("flex gap-3 rounded-2xl p-3.5 transition-colors", n.read ? "bg-transparent hover:bg-mist" : "bg-card shadow-[var(--shadow-card)]")}
            >
              <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", n.kind === "security" ? "bg-danger/10 text-danger" : "pz-tile text-mint")}>
                <Icon className="size-[18px]" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate text-[14px] font-medium tracking-snug text-ink">{n.title}</span>
                  {!n.read && <span className="size-2 shrink-0 rounded-full bg-emerald" aria-label="Unread" />}
                </span>
                <span className="mt-0.5 block text-[13px] leading-snug text-ink-muted">{n.body}</span>
                <time suppressHydrationWarning className="mt-1 block text-[11.5px] text-ink-muted/80">
                  {timeAgo(n.createdAt)}
                </time>
              </span>
            </RippleLink>
          </li>
        );
      })}
    </ul>
  );
}

export function NotificationsPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const markAll = useWallet((s) => s.markAllNotificationsRead);
  const unread = useWallet((s) => s.notifications.filter((n) => !n.read).length);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Notifications"
      description={unread ? `${unread} unread` : "All caught up"}
      footer={
        <div className="flex gap-2">
          <Button variant="soft" block onClick={markAll} disabled={!unread}>
            Mark all as read
          </Button>
          <Button variant="secondary" block href="/settings#notifications">
            Preferences
          </Button>
        </div>
      }
    >
      <NotificationList onNavigate={onClose} />
    </Sheet>
  );
}
