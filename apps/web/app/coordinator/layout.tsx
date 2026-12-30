'use client';

import { ReactNode } from 'react';
import { AppShell, NavItem } from '@/components/app-shell';

const NAV_ITEMS: NavItem[] = [
  { href: '/coordinator', key: 'dashboard' },
  { href: '/coordinator/activities', key: 'activities' },
  { href: '/coordinator/teachers', key: 'teachers' },
  { href: '/coordinator/reports', key: 'reports', feature: 'featureMonthlyReports' },
  { href: '/coordinator/students', key: 'students' },
  { href: '/coordinator/announcements', key: 'announcements', feature: 'featureAnnouncements' },
  { href: '/coordinator/wing-report', key: 'wingReport' },
  { href: '/coordinator/teacher-leaves', key: 'teacherLeaves' },
];

export default function CoordinatorLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell home="/coordinator" roles={['coordinator']} items={NAV_ITEMS}>
      {children}
    </AppShell>
  );
}
