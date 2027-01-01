'use client';

import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Loader2, Menu, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useBranding } from '@/lib/BrandingContext';
import { SchoolFeatures, useFeatures } from '@/lib/FeaturesContext';
import { useLanguage } from '@/lib/LanguageContext';
import { useAuthStore } from '@/lib/store';
import { t, TranslationKey } from '@/lib/translations';
import { useSessionGuard } from '@/lib/useSessionGuard';
import { cn } from '@/lib/utils';
import { LogoutButton } from '@/components/logout-button';
import { NotificationBell } from '@/components/notification-bell';
import { PortalToggles } from '@/components/portal-toggles';
import { Button } from '@/components/ui/button';
import { LoadingDashboard } from '@/components/shared/Loading';
import { WrongPortalAccess } from '@/components/wrong-portal';

export interface NavItem {
  href: string;
  key: TranslationKey;
  /** Shown only while the school has this feature switched on. */
  feature?: keyof SchoolFeatures;
  hidden?: boolean;
  /** Small count after the label; 0 shows nothing. */
  count?: number;
}

interface AppShellProps {
  /** First path segment, e.g. "/teacher"; also the dashboard's address. */
  home: string;
  roles: string[];
  items: NavItem[];
  children: ReactNode;
  /** Added after the school's name in the sidebar. */
  suffix?: string;
  /** Extra header content, e.g. the admin's search. */
  headerExtra?: ReactNode;
  /** The super admin has no notifications page. */
  notifications?: boolean;
  /** The portal still has something to check before showing the page. */
  loading?: boolean;
  /** Only the page, without sidebar and header (setup wizard). */
  bare?: boolean;
}

function Brand({ suffix }: { suffix?: string }) {
  const { branding } = useBranding();
  if (branding.logoUrl) {
    return (
      <Image
        src={branding.logoUrl}
        alt={branding.portalName}
        width={160}
        height={40}
        unoptimized
        className="h-10 w-auto max-w-full object-contain object-left"
      />
    );
  }
  return (
    <span className="break-words font-display text-lg font-semibold leading-tight">
      {branding.portalName}
      {suffix && ` ${suffix}`}
    </span>
  );
}

// The server has no layout to measure, and warns about useLayoutEffect.
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** The register's index: the page you are on is a paper tab that runs into
 * the page itself. */
function NavList({ home, items, joined }: { home: string; items: NavItem[]; joined: boolean }) {
  const pathname = usePathname() ?? '';
  const { language } = useLanguage();
  // The clicked tab is marked at once, before the new page has loaded.
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  useEffect(() => setPendingHref(null), [pathname]);

  const current = pendingHref ?? pathname;

  // The paper tab lies behind the links and slides to the current one. Until
  // it has been measured, the link has the paper colour itself.
  const listRef = useRef<HTMLUListElement>(null);
  const [tab, setTab] = useState<{ top: number; height: number } | null>(null);
  useBrowserLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const place = () => {
      const link = list.querySelector<HTMLElement>('[aria-current=page]');
      setTab((old) => {
        if (!link) return null;
        const next = { top: link.offsetTop, height: link.offsetHeight };
        return old && old.top === next.top && old.height === next.height ? old : next;
      });
    };
    place();
    const resize = new ResizeObserver(place); // another font or language
    resize.observe(list);
    return () => resize.disconnect();
  }, [current, items]);

  return (
    <ul ref={listRef} className={cn('relative flex flex-col gap-0.5 pl-3', !joined && 'pr-3')}>
      {tab && (
        <li
          aria-hidden="true"
          className={cn(
            'absolute left-3 top-0 bg-background transition-transform duration-200 ease-out',
            joined ? 'right-0 rounded-l-md' : 'right-3 rounded-md'
          )}
          style={{ height: tab.height, transform: `translateY(${tab.top}px)` }}
        />
      )}
      {items.map((item) => {
        const isActive = item.href === home ? current === home : current.startsWith(item.href);
        const isPending = pendingHref === item.href && pendingHref !== pathname;
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              prefetch
              aria-current={isActive ? 'page' : undefined}
              onClick={() => setPendingHref(item.href)}
              className={cn(
                'relative flex min-h-10 items-center justify-between gap-2 px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-sidebar-foreground',
                joined ? 'rounded-l-md' : 'rounded-md',
                isActive ? cn('text-primary-ink', !tab && 'bg-background') : 'hover:bg-sidebar-foreground/10'
              )}
            >
              <span lang={language}>{t(item.key, language)}</span>
              {isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : item.count ? (
                <span className="rounded-full bg-destructive px-1.5 text-xs font-semibold text-destructive-foreground">
                  {item.count}
                </span>
              ) : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Sidebar, header and mobile menu, shared by every portal. Also restores
 * the session after a reload and keeps other roles out. */
export function AppShell({
  home,
  roles,
  items,
  children,
  suffix,
  headerExtra,
  notifications = true,
  loading = false,
  bare = false,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, clearAuth } = useAuthStore();
  const { language } = useLanguage();
  const { hasFeature } = useFeatures();
  const checkingSession = useSessionGuard();
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [pathname]);

  async function handleLogout() {
    try {
      await api.post('/api/auth/logout');
    } finally {
      clearAuth();
      router.push('/login');
    }
  }

  if (checkingSession || loading) {
    return (
      <div className="flex min-h-screen">
        <div className="hidden w-60 shrink-0 border-l-4 border-spine bg-sidebar lg:block" />
        <div className="min-w-0 flex-1">
          <div className="h-14 border-b bg-card" />
          <div className="p-4 sm:p-6">
            <LoadingDashboard />
          </div>
        </div>
      </div>
    );
  }

  if (user && !roles.includes(user.role)) {
    return <WrongPortalAccess role={user.role} />;
  }

  const direction = language === 'ur' ? 'rtl' : 'ltr';

  if (bare) {
    return (
      <main className="min-h-screen p-4 sm:p-6" dir={direction}>
        {children}
      </main>
    );
  }

  const visibleItems = items.filter((item) => !item.hidden && (!item.feature || hasFeature(item.feature)));

  return (
    <div className="flex min-h-screen">
      <a
        href="#content"
        className="sr-only z-50 rounded-md bg-card px-4 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to content
      </a>

      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col overflow-y-auto border-l-4 border-spine bg-sidebar text-sidebar-foreground lg:flex">
        <div className="px-6 pb-6 pt-5">
          <Brand suffix={suffix} />
        </div>
        <nav aria-label="Main" className="pb-6">
          <NavList home={home} items={visibleItems} joined />
        </nav>
      </aside>

      {/* min-w-0 lets wide tables scroll inside the page instead of
          stretching it past the edge of a phone. */}
      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b bg-card px-4 py-2.5 sm:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <DialogPrimitive.Root open={menuOpen} onOpenChange={setMenuOpen}>
              <DialogPrimitive.Trigger asChild>
                <Button variant="ghost" size="icon" className="-ml-2 shrink-0 lg:hidden" aria-label="Open menu">
                  <Menu />
                </Button>
              </DialogPrimitive.Trigger>
              <DialogPrimitive.Portal>
                <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/60 data-[state=closed]:animate-out data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 lg:hidden" />
                <DialogPrimitive.Content
                  aria-describedby={undefined}
                  className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col overflow-y-auto border-l-4 border-spine bg-sidebar text-sidebar-foreground shadow-xl focus:outline-none data-[state=closed]:animate-out data-[state=open]:animate-in data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left lg:hidden"
                >
                  <DialogPrimitive.Title className="sr-only">Menu</DialogPrimitive.Title>
                  <div className="flex items-start justify-between gap-3 px-6 pb-6 pt-5">
                    <Brand suffix={suffix} />
                    <DialogPrimitive.Close
                      className="-mr-3 -mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-md hover:bg-sidebar-foreground/10 focus-visible:outline-sidebar-foreground"
                      aria-label="Close menu"
                    >
                      <X className="h-5 w-5" />
                    </DialogPrimitive.Close>
                  </div>
                  <nav aria-label="Main" className="pb-6">
                    <NavList home={home} items={visibleItems} joined={false} />
                  </nav>
                </DialogPrimitive.Content>
              </DialogPrimitive.Portal>
            </DialogPrimitive.Root>
            <span className="truncate text-sm font-medium">{user?.name}</span>
          </div>

          {headerExtra && <div className="order-last w-full md:order-none md:w-80">{headerExtra}</div>}

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {notifications && <NotificationBell href={`${home}/notifications`} />}
            <PortalToggles />
            <LogoutButton onConfirm={handleLogout} label={t('logout', language)} />
          </div>
        </header>

        <main id="content" tabIndex={-1} className="flex-1 p-4 focus:outline-none sm:p-6" dir={direction}>
          {children}
        </main>
      </div>
    </div>
  );
}
