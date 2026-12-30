'use client';

import { ReactNode, useEffect } from 'react';
import { AppShell, NavItem } from '@/components/app-shell';
import { useBranding } from '@/lib/BrandingContext';

const NAV_ITEMS: NavItem[] = [
  { href: '/super-admin', key: 'dashboard' },
  { href: '/super-admin/schools', key: 'schools' },
  { href: '/super-admin/audit', key: 'auditLog' },
  { href: '/super-admin/backup', key: 'backup' },
];

export default function SuperAdminLayout({ children }: { children: ReactNode }) {
  const { resetToDefaultBranding } = useBranding();

  // This portal never shows a school's look.
  useEffect(() => {
    resetToDefaultBranding();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <AppShell home="/super-admin" roles={['super_admin']} items={NAV_ITEMS} notifications={false}>
      {children}
    </AppShell>
  );
}
