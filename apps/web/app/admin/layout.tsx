'use client';

import { ReactNode, useEffect, useState } from 'react';
import { AdminSearchBar } from '@/components/admin-search-bar';
import { AppShell, NavItem } from '@/components/app-shell';
import { api } from '@/lib/api';
import { useFeatures } from '@/lib/FeaturesContext';
import { useAuthStore } from '@/lib/store';

const NAV_ITEMS: NavItem[] = [
  { href: '/admin', key: 'dashboard' },
  { href: '/admin/teachers', key: 'teachers' },
  { href: '/admin/students-classes', key: 'studentsAndClasses' },
  { href: '/admin/coordinators', key: 'coordinators', feature: 'featureCoordinator' },
  { href: '/admin/subjects', key: 'subjects' },
  { href: '/admin/timetable', key: 'timetable', feature: 'featureTimetable' },
  { href: '/admin/announcements', key: 'announcements', feature: 'featureAnnouncements' },
  { href: '/admin/report-cards', key: 'reportCards', feature: 'featureReportCards' },
  { href: '/admin/calendar', key: 'calendar', feature: 'featureCalendar' },
  { href: '/admin/leave-requests', key: 'leaveRequests', feature: 'featureLeaveRequests' },
  { href: '/admin/consent-forms', key: 'consentForms', feature: 'featureConsentForms' },
  { href: '/admin/staff-leaves', key: 'staffLeaves' },
  { href: '/admin/at-risk', key: 'atRiskStudents', feature: 'featureAiInsights' },
  { href: '/admin/finance-officer', key: 'financeOfficer', feature: 'featureFinance' },
  { href: '/admin/school-settings', key: 'schoolSettings' },
];

export default function AdminLayout({ children }: { children: ReactNode }) {
  const isAdmin = useAuthStore((s) => Boolean(s.accessToken) && s.user?.role === 'school_admin');
  const { hasFeature } = useFeatures();
  const [highRiskCount, setHighRiskCount] = useState(0);

  // How many students are at high risk, next to the menu entry.
  const showRisk = isAdmin && hasFeature('featureAiInsights');
  useEffect(() => {
    if (!showRisk) {
      setHighRiskCount(0);
      return;
    }
    api
      .get<{ success: boolean; data: { riskLevel: string }[] }>('/api/admin/at-risk-students')
      .then((res) => setHighRiskCount(res.data.data.filter((s) => s.riskLevel === 'high').length))
      .catch(() => {});
  }, [showRisk]);

  const items = NAV_ITEMS.map((item) => (item.key === 'atRiskStudents' ? { ...item, count: highRiskCount } : item));

  return (
    <AppShell home="/admin" roles={['school_admin']} items={items} headerExtra={<AdminSearchBar />}>
      {children}
    </AppShell>
  );
}
