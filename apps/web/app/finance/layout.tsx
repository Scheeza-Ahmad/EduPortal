'use client';

import { ReactNode, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { AppShell, NavItem } from '@/components/app-shell';
import { api } from '@/lib/api';
import { useAuthStore } from '@/lib/store';

const NAV_ITEMS: NavItem[] = [
  { href: '/finance', key: 'dashboard' },
  { href: '/finance/setup', key: 'setup' },
  { href: '/finance/fee-structure', key: 'feeStructure' },
  { href: '/finance/student-fees', key: 'studentFees' },
  { href: '/finance/reports', key: 'reports' },
];

const WIZARD = '/finance/wizard';

export default function FinanceLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const role = useAuthStore((s) => (s.accessToken ? s.user?.role : undefined));
  const [checkingSetup, setCheckingSetup] = useState(true);
  const isWizard = pathname === WIZARD;

  // The setup wizard comes first: every other page needs its settings.
  useEffect(() => {
    if (!role) return; // session not restored yet
    if (role !== 'finance' || isWizard) {
      setCheckingSetup(false);
      return;
    }

    let cancelled = false;
    setCheckingSetup(true);
    api
      .get('/api/finance/setup/settings')
      .then((res) => {
        if (cancelled) return;
        if (res.data?.data) setCheckingSetup(false);
        else router.replace(WIZARD);
      })
      .catch(() => {
        if (!cancelled) setCheckingSetup(false);
      });
    return () => {
      cancelled = true;
    };
  }, [role, isWizard, router]);

  return (
    <AppShell
      home="/finance"
      roles={['finance']}
      items={NAV_ITEMS}
      suffix="Finance"
      loading={checkingSetup}
      bare={isWizard}
    >
      {children}
    </AppShell>
  );
}
