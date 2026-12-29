'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell } from 'lucide-react';
import { useUnreadNotifications } from '@/lib/notifications';

/** Header bell with the unread count. `href` is the portal's own notifications page. */
export function NotificationBell({ href }: { href: string }) {
  const pathname = usePathname();
  const { unreadCount, refreshUnreadCount } = useUnreadNotifications();

  // Moving to another page also checks for new ones.
  useEffect(() => {
    refreshUnreadCount();
  }, [pathname, refreshUnreadCount]);

  return (
    <Link
      href={href}
      className="relative flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
      aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
    >
      <Bell className="h-4 w-4" />
      {unreadCount > 0 && (
        <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-medium leading-none text-destructive-foreground">
          {unreadCount > 9 ? '9+' : unreadCount}
        </span>
      )}
    </Link>
  );
}
