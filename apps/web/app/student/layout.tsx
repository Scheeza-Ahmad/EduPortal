'use client';

import { ReactNode, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { AppShell, NavItem } from '@/components/app-shell';
import { api } from '@/lib/api';
import { useUnreadNotifications } from '@/lib/notifications';
import { useAuthStore } from '@/lib/store';

const NAV_ITEMS: NavItem[] = [
  { href: '/student', key: 'dashboard' },
  { href: '/student/activities', key: 'activities' },
  { href: '/student/grades', key: 'grades' },
  { href: '/student/attendance', key: 'attendance', feature: 'featureAttendance' },
  { href: '/student/timetable', key: 'timetable', feature: 'featureTimetable' },
  { href: '/student/leave', key: 'myLeave', feature: 'featureLeaveRequests' },
  { href: '/student/fees', key: 'fees', feature: 'featureFinance' },
  { href: '/student/badges', key: 'badges', feature: 'featureBadges' },
  { href: '/student/insights', key: 'insights', feature: 'featureAiInsights' },
  { href: '/student/notifications', key: 'notifications' },
];

export default function StudentLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const accessToken = useAuthStore((s) => s.accessToken);
  const { refreshUnreadCount } = useUnreadNotifications();

  // New-activity popups — checked on mount and every 5 minutes. Marking a
  // notification read the moment its toast is shown (rather than waiting for
  // dismiss) keeps this idempotent: the next poll's `unread=true` filter
  // naturally excludes it, so it's never shown twice.
  useEffect(() => {
    if (!accessToken) return;

    async function checkNewActivityToasts() {
      try {
        const res = await api.get<{
          success: boolean;
          data: { notifications: { id: string; type: string; message: string }[] };
        }>('/api/notifications', { params: { unread: 'true', limit: 100 } });

        const activityNotifications = res.data.data.notifications.filter(
          (n) => n.type === 'ACTIVITY_PUBLISHED'
        );

        for (const n of activityNotifications) {
          toast('New activity', {
            description: n.message,
            duration: 8000,
            action: {
              label: 'View Activity',
              onClick: () => router.push('/student/activities'),
            },
          });
        }

        if (activityNotifications.length > 0) {
          await Promise.allSettled(activityNotifications.map((n) => api.patch(`/api/notifications/${n.id}/read`)));
          refreshUnreadCount();
        }
      } catch {
        // ignore — the notification bell/page still show these if this poll fails
      }
    }

    checkNewActivityToasts();
    const interval = setInterval(checkNewActivityToasts, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [accessToken, router, refreshUnreadCount]);

  return (
    <AppShell home="/student" roles={['student']} items={NAV_ITEMS}>
      {children}
    </AppShell>
  );
}
