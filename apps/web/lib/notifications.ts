import useSWR from 'swr';
import { api } from '@/lib/api';
import { useAuthStore } from '@/lib/store';

export interface Notification {
  id: string;
  type: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

const LABELS: Record<string, string> = {
  ABSENCE_STREAK: 'Attendance',
  ATTENDANCE_NOT_MARKED: 'Attendance',
  ACTIVITY_PUBLISHED: 'New activity',
  ASSIGNED_COORDINATOR: 'Coordinator role',
  CONSENT_FORM_NEW: 'Consent form',
  FINANCE_REPORT_SUBMITTED: 'Finance report',
  GRADED: 'Grade',
  announcement: 'Announcement',
  subject_assigned: 'New subject',
  timetable: 'Timetable',
};

const LABELS_BY_PREFIX: [string, string][] = [
  ['DUE_DATE_REMINDER_24H', 'Due soon'],
  ['DUE_DATE_REMINDER_2H', 'Due very soon'],
  ['LEAVE_REQUEST', 'Leave request'],
  ['TEACHER_LEAVE', 'Teacher leave'],
  ['MONTHLY_REPORT', 'Monthly report'],
  ['WING_REPORT', 'Wing report'],
];

export function notificationLabel(type: string): string {
  const label = LABELS[type] ?? LABELS_BY_PREFIX.find(([prefix]) => type.startsWith(prefix))?.[1];
  if (label) return label;
  const words = type.replace(/_/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const REFRESH_MS = 2 * 60 * 1000;

/** Unread count for the signed-in user, shared by the bell and the
 * notifications page so both always show the same number. */
export function useUnreadNotifications() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const userId = useAuthStore((s) => s.user?.id);
  const { data, mutate } = useSWR(
    accessToken && userId ? ['unread-notifications', userId] : null,
    async () => {
      const res = await api.get<{ success: boolean; data: { unreadCount: number } }>('/api/notifications/unread-count');
      return res.data.data.unreadCount;
    },
    { refreshInterval: REFRESH_MS, revalidateOnFocus: true }
  );
  return { unreadCount: data ?? 0, refreshUnreadCount: mutate };
}
