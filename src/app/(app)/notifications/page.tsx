"use client";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/primitives";
import { NotificationList } from "@/components/app/notifications-panel";
import { useWallet } from "@/lib/store/wallet";

export default function NotificationsPage() {
  const markAll = useWallet((s) => s.markAllNotificationsRead);
  const unread = useWallet((s) => s.notifications.filter((n) => !n.read).length);
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] font-medium tracking-display text-ink">Notifications</h1>
          <p className="text-[14px] text-ink-muted">{unread ? `${unread} unread` : "All caught up"}</p>
        </div>
        <Button size="sm" variant="soft" onClick={markAll} disabled={!unread}>
          Mark all as read
        </Button>
      </div>
      <Card className="p-2">
        <NotificationList />
      </Card>
    </div>
  );
}
