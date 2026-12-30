'use client';

import { ReactNode, useEffect, useState } from 'react';
import { AppShell, NavItem } from '@/components/app-shell';
import { api } from '@/lib/api';
import { useAuthStore } from '@/lib/store';

const NAV_ITEMS: (NavItem & { classTeacherOnly?: boolean })[] = [
  { href: '/teacher', key: 'dashboard' },
  { href: '/teacher/activities', key: 'activities' },
  { href: '/teacher/attendance', key: 'attendance', feature: 'featureAttendance', classTeacherOnly: true },
  { href: '/teacher/classes', key: 'myClasses' },
  { href: '/teacher/timetable', key: 'timetable', feature: 'featureTimetable' },
  { href: '/teacher/announcements', key: 'announcements', feature: 'featureAnnouncements' },
  { href: '/teacher/monthly-report', key: 'monthlyReport', feature: 'featureMonthlyReports' },
  { href: '/teacher/class-fees', key: 'classFees', feature: 'featureFinance', classTeacherOnly: true },
  { href: '/teacher/leave-requests', key: 'leaveRequests', feature: 'featureLeaveRequests', classTeacherOnly: true },
  { href: '/teacher/my-leave', key: 'myLeave' },
];

export default function TeacherLayout({ children }: { children: ReactNode }) {
  const { accessToken, user } = useAuthStore();
  const [isClassTeacher, setIsClassTeacher] = useState(false);

  // Attendance, class fees and leave requests are only for a class teacher.
  useEffect(() => {
    if (!accessToken || !user) return;
    api
      .get<{ success: boolean; data: { classes: { classTeacherId: string | null }[] } }>('/api/teacher/classes')
      .then((res) => setIsClassTeacher(res.data.data.classes.some((c) => c.classTeacherId === user.id)))
      .catch(() => {});
  }, [accessToken, user]);

  const items = NAV_ITEMS.map(({ classTeacherOnly, ...item }) => ({
    ...item,
    hidden: classTeacherOnly && !isClassTeacher,
  }));

  return (
    <AppShell home="/teacher" roles={['teacher', 'coordinator']} items={items}>
      {children}
    </AppShell>
  );
}
