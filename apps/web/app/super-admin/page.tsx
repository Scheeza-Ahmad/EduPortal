'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { openBrandingPreview } from '@/lib/BrandingContext';
import { Recharts } from '@/components/recharts';

// Fix 7 — recharts kept out of the initial bundle; loaded client-side only
// when this dashboard is actually visited.
import { cn, codeToWords } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorState } from '@/components/shared/ErrorState';
import { formatDateTime, formatDay } from '@/lib/dates';
import { BreakdownBar } from '@/components/shared/BreakdownBar';
import { ChevronDown, ChevronUp, ClipboardCheck, LucideIcon, School, Settings, User } from 'lucide-react';
import { CHART, chartAxis, chartGrid, chartLegend, chartTooltip, chartValueAxis } from '@/lib/chartTheme';
import { LoadingDashboard } from '@/components/shared/Loading';

// ---------------------------------------------------------------
// Types
// ---------------------------------------------------------------

interface Stats {
  totalSchools: number;
  schoolsPercentChange: number;
  usersByRole: { role: string; count: number }[];
  totalSubmissions: number;
  totalSubmissionsThisMonth: number;
  storage: { usedBytes: number; limitBytes: number; percentUsed: number } | null;
}

interface UserGrowthPoint {
  month: string;
  students: number;
  teachers: number;
  admins: number;
}

interface ActivityTrendPoint {
  date: string;
  activities: number;
  submissions: number;
}

interface SubmissionRate {
  onTime: number;
  late: number;
  pending: number;
}

interface SchoolOverviewRow {
  id: string;
  name: string;
  studentCount: number;
  teacherCount: number;
  submissionCount: number;
  lastActive: string | null;
  isActive: boolean;
}

interface Analytics {
  userGrowth: UserGrowthPoint[];
  activityTrend: ActivityTrendPoint[];
  submissionRate: SubmissionRate;
  schoolsOverview: SchoolOverviewRow[];
}

interface AuditLogEntry {
  id: string;
  userId: string;
  action: string;
  targetTable: string | null;
  createdAt: string;
  user: { name: string } | null;
}

interface PortalRow {
  id: string;
  name: string;
  admin: { id: string; name: string; email: string } | null;
  isActive: boolean;
}

// ---------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------

function formatTimeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function actionIcon(action: string, targetTable: string | null): LucideIcon {
  if (action.includes('SCHOOL') || targetTable === 'School') return School;
  if (action.includes('GRADE') || targetTable === 'Grade') return ClipboardCheck;
  if (['BACKUP', 'IMPERSONATE'].some((a) => action.includes(a))) return Settings;
  return User;
}

function formatBytes(bytes: number): string {
  const gb = bytes / (1024 * 1024 * 1024);
  return `${gb.toFixed(1)}GB`;
}

// ---------------------------------------------------------------
// Overview stat card
// ---------------------------------------------------------------

function StatCard({
  label,
  value,
  delta,
  sub,
}: {
  label: string;
  value: string;
  delta?: number;
  sub?: string;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex items-baseline gap-2">
          <p className="text-3xl font-bold">{value}</p>
          {delta !== undefined && (
            <span
              className={cn(
                'text-xs font-medium',
                delta > 0 ? 'text-success-ink' : delta < 0 ? 'text-destructive' : 'text-muted-foreground'
              )}
            >
              {delta > 0 ? '+' : ''}
              {delta}% vs last month
            </span>
          )}
        </div>
        {sub && <p className="mt-1 text-xs text-muted-foreground">{sub}</p>}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------
// Page
// ---------------------------------------------------------------

const GROWTH_LINES = [
  { key: 'students', name: 'Students', color: CHART.series[0] },
  { key: 'teachers', name: 'Teachers', color: CHART.series[1] },
  { key: 'admins', name: 'Admins', color: CHART.series[2] },
];

type SortKey = 'name' | 'studentCount' | 'teacherCount' | 'submissionCount' | 'lastActive';

export default function SuperAdminDashboardPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [feed, setFeed] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [portals, setPortals] = useState<PortalRow[]>([]);
  const [viewingPortalId, setViewingPortalId] = useState<string | null>(null);

  async function loadFeed() {
    try {
      const res = await api.get<{ success: boolean; data: { logs: AuditLogEntry[] } }>(
        '/api/super/audit-logs?limit=20'
      );
      setFeed(res.data.data.logs);
    } catch {
      // Non-fatal — the feed will just stay empty/stale.
    }
  }

  async function loadPortals() {
    try {
      const res = await api.get<{ success: boolean; data: { schools: PortalRow[] } }>(
        '/api/super/schools?limit=100'
      );
      setPortals(res.data.data.schools);
    } catch {
      // Non-fatal — the portal list will just stay empty.
    }
  }

  async function handleViewPortal(school: PortalRow) {
    setViewingPortalId(school.id);
    try {
      const res = await api.get<{
        success: boolean;
        data: Partial<{
          portalName: string;
          logoUrl: string | null;
          primaryColor: string;
          sidebarColor: string | null;
          accentColor: string;
          fontFamily: string;
          loginBgColor: string;
          loginMessage: string | null;
        }>;
      }>(`/api/super/schools/${school.id}/branding`);
      const b = res.data.data;
      // Opens this school's look in a new tab without touching any saved
      // branding, so this session and real school users are never disturbed.
      openBrandingPreview({
        portalName: b.portalName || school.name,
        schoolName: school.name,
        logoUrl: b.logoUrl ?? null,
        primaryColor: b.primaryColor || '#1a56db',
        sidebarColor: b.sidebarColor ?? null,
        accentColor: b.accentColor || '#f97316',
        fontFamily: b.fontFamily || 'Inter',
        loginBgColor: b.loginBgColor || '#ffffff',
        loginMessage: b.loginMessage ?? null,
      });
    } catch {
      // The branding couldn't be loaded — open the plain login page instead.
      window.open('/login', '_blank', 'noopener,noreferrer');
    } finally {
      setViewingPortalId(null);
    }
  }

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const [statsRes, analyticsRes] = await Promise.all([
          api.get<{ success: boolean; data: Stats }>('/api/super/stats'),
          api.get<{ success: boolean; data: Analytics }>('/api/super/analytics'),
        ]);
        if (cancelled) return;
        setStats(statsRes.data.data);
        setAnalytics(analyticsRes.data.data);
        await Promise.all([loadFeed(), loadPortals()]);
      } catch {
        if (!cancelled) setError('Failed to load dashboard data.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();

    // "Live" feed — refresh every 30s.
    const interval = setInterval(loadFeed, 30000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  const totalActiveUsers = stats?.usersByRole.reduce((sum, r) => sum + r.count, 0) ?? 0;
  const usersBreakdown = useMemo(() => {
    if (!stats) return '';
    const byRole = new Map(stats.usersByRole.map((r) => [r.role, r.count]));
    return (
      [
        [byRole.get('school_admin') ?? 0, 'admins'],
        [byRole.get('teacher') ?? 0, 'teachers'],
        [byRole.get('student') ?? 0, 'students'],
        [byRole.get('parent') ?? 0, 'parents'],
      ] as [number, string][]
    )
      .filter(([count]) => count > 0)
      .map(([count, label]) => `${count} ${label}`)
      .join(' · ');
  }, [stats]);

  const submissionParts = useMemo(() => {
    if (!analytics) return [];
    const { onTime, late, pending } = analytics.submissionRate;
    return [
      { label: 'On time', value: onTime, color: CHART.good },
      { label: 'Late', value: late, color: CHART.bad },
      { label: 'Not handed in', value: pending, color: CHART.due },
    ];
  }, [analytics]);
  const hasSubmissionData = submissionParts.some((d) => d.value > 0);

  const sortedSchools = useMemo(() => {
    if (!analytics) return [];
    const rows = [...analytics.schoolsOverview];
    rows.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'name') cmp = a.name.localeCompare(b.name);
      else if (sortKey === 'lastActive') {
        cmp = (a.lastActive ? new Date(a.lastActive).getTime() : 0) -
          (b.lastActive ? new Date(b.lastActive).getTime() : 0);
      } else {
        cmp = a[sortKey] - b[sortKey];
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return rows;
  }, [analytics, sortKey, sortDir]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  }


  if (loading) return <LoadingDashboard />;

  if (error) {
    return <ErrorState message={error} />;
  }

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold">Dashboard</h1>

      {/* Overview cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Schools"
          value={String(stats?.totalSchools ?? 0)}
          delta={stats?.schoolsPercentChange}
        />
        <StatCard
          label="Total Active Users"
          value={String(totalActiveUsers)}
          sub={usersBreakdown}
        />
        <StatCard
          label="Submissions This Month"
          value={String(stats?.totalSubmissionsThisMonth ?? 0)}
          sub={`${stats?.totalSubmissions ?? 0} all-time`}
        />
        <StatCard
          label="Platform Storage Used"
          value={stats?.storage ? `${stats.storage.percentUsed}%` : 'N/A'}
          sub={
            stats?.storage
              ? `${formatBytes(stats.storage.usedBytes)} of ${formatBytes(stats.storage.limitBytes)}`
              : 'Cloudinary not configured'
          }
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        {/* Main column: charts + table */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">User Growth (last 6 months)</CardTitle>
            </CardHeader>
            <CardContent>
              <Recharts height={260}>
                {({
                  ResponsiveContainer,
                  CartesianGrid,
                  Legend,
                  Line,
                  LineChart,
                  Tooltip,
                  XAxis,
                  YAxis,
                }) => (
                  <ResponsiveContainer width="100%" height={260}>
                    <LineChart data={analytics?.userGrowth ?? []}>
                      <CartesianGrid {...chartGrid} />
                      <XAxis dataKey="month" {...chartAxis} />
                      <YAxis {...chartValueAxis} allowDecimals={false} />
                      <Tooltip {...chartTooltip} />
                      <Legend {...chartLegend} />
                      {GROWTH_LINES.map(({ key, name, color }) => (
                        <Line
                          key={key}
                          type="monotone"
                          dataKey={key}
                          name={name}
                          stroke={color}
                          strokeWidth={2}
                          dot={{ r: 4, fill: color, stroke: 'var(--card)', strokeWidth: 2 }}
                        />
                      ))}
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </Recharts>
            </CardContent>
          </Card>

          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Activity (last 7 days)</CardTitle>
              </CardHeader>
              <CardContent>
                <Recharts height={240}>
                  {({
                    ResponsiveContainer,
                    Bar,
                    BarChart,
                    CartesianGrid,
                    Legend,
                    Tooltip,
                    XAxis,
                    YAxis,
                  }) => (
                    <ResponsiveContainer width="100%" height={240}>
                      <BarChart data={analytics?.activityTrend ?? []} barGap={2}>
                        <CartesianGrid {...chartGrid} />
                        <XAxis dataKey="date" {...chartAxis} tickFormatter={(d: string) => formatDay(d).split(' ').slice(0, 2).join(' ')} />
                        <YAxis {...chartValueAxis} allowDecimals={false} />
                        <Tooltip {...chartTooltip} labelFormatter={(d: string) => formatDay(d)} />
                        <Legend {...chartLegend} />
                        <Bar dataKey="activities" name="Activities" fill={CHART.series[0]} radius={[4, 4, 0, 0]} maxBarSize={24} />
                        <Bar dataKey="submissions" name="Submissions" fill={CHART.series[1]} radius={[4, 4, 0, 0]} maxBarSize={24} />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </Recharts>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Submission Rate</CardTitle>
              </CardHeader>
              <CardContent>
                {hasSubmissionData ? (
                  <BreakdownBar parts={submissionParts} unit="expected submissions" />
                ) : (
                  <p className="text-sm text-muted-foreground">Appears once students start handing in work.</p>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Schools Overview</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    {(
                      [
                        ['name', 'School'],
                        ['studentCount', 'Students'],
                        ['teacherCount', 'Teachers'],
                        ['submissionCount', 'Submissions'],
                        ['lastActive', 'Last Active'],
                      ] as [SortKey, string][]
                    ).map(([key, label]) => (
                      <th
                        key={key}
                        aria-sort={sortKey !== key ? undefined : sortDir === 'asc' ? 'ascending' : 'descending'}
                        className="py-1 pr-4 font-medium"
                      >
                        <button
                          type="button"
                          className="flex items-center gap-1 py-1 hover:text-foreground"
                          onClick={() => toggleSort(key)}
                        >
                          {label}
                          {sortKey === key &&
                            (sortDir === 'asc' ? (
                              <ChevronUp className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="h-4 w-4" aria-hidden="true" />
                            ))}
                        </button>
                      </th>
                    ))}
                    <th className="py-2 pr-4 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedSchools.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-muted-foreground">
                        No schools yet.
                      </td>
                    </tr>
                  ) : (
                    sortedSchools.map((school) => (
                      <Fragment key={school.id}>
                        <tr
                          className="cursor-pointer border-b last:border-b-0 hover:bg-muted/40"
                          onClick={() =>
                            setExpandedId((id) => (id === school.id ? null : school.id))
                          }
                        >
                          <td className="py-2 pr-4">
                            {/* The whole row opens on click; this button is for the keyboard. */}
                            <button type="button" className="text-left font-medium" aria-expanded={expandedId === school.id}>
                              {school.name}
                            </button>
                          </td>
                          <td className="py-2 pr-4">{school.studentCount}</td>
                          <td className="py-2 pr-4">{school.teacherCount}</td>
                          <td className="py-2 pr-4">{school.submissionCount}</td>
                          <td className="py-2 pr-4 text-muted-foreground">
                            {school.lastActive ? formatTimeAgo(school.lastActive) : 'Never'}
                          </td>
                          <td className="py-2 pr-4">
                            <Badge variant={school.isActive ? 'default' : 'secondary'}>
                              {school.isActive ? 'Active' : 'Inactive'}
                            </Badge>
                          </td>
                        </tr>
                        {expandedId === school.id && (
                          <tr className="border-b bg-muted/20 last:border-b-0">
                            <td colSpan={6} className="px-4 py-3 text-xs text-muted-foreground">
                              Submissions per student:{' '}
                              {school.studentCount > 0
                                ? (school.submissionCount / school.studentCount).toFixed(1)
                                : '—'}{' '}
                              · Last activity:{' '}
                              {school.lastActive
                                ? formatDateTime(school.lastActive)
                                : 'No recorded activity yet'}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>

        {/* Sidebar: recent activity feed */}
        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="text-base">Recent Activity</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {feed.length === 0 ? (
              <p className="text-sm text-muted-foreground">No recent activity.</p>
            ) : (
              feed.map((entry) => {
                const Icon = actionIcon(entry.action, entry.targetTable);
                return (
                  <div key={entry.id} className="flex items-start gap-2 text-sm">
                    <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{codeToWords(entry.action)}</p>
                      <p className="text-xs text-muted-foreground">
                        by {entry.user?.name ?? 'Unknown user'} · {formatTimeAgo(entry.createdAt)}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">School Portals</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {portals.length === 0 ? (
            <p className="text-sm text-muted-foreground">No schools yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">School Name</th>
                  <th className="py-2 pr-4 font-medium">Admin</th>
                  <th className="py-2 pr-4 font-medium">Status</th>
                  <th className="py-2 pr-4 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {portals.map((school) => (
                  <tr key={school.id} className="border-b last:border-b-0">
                    <td className="py-2 pr-4 font-medium">{school.name}</td>
                    <td className="py-2 pr-4 text-muted-foreground">
                      {school.admin ? school.admin.name : 'Not assigned'}
                    </td>
                    <td className="py-2 pr-4">
                      <Badge variant={school.isActive ? 'default' : 'secondary'}>
                        {school.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </td>
                    <td className="py-2 pr-4 space-x-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={viewingPortalId === school.id}
                        onClick={() => handleViewPortal(school)}
                      >
                        {viewingPortalId === school.id ? '...' : 'View Portal'}
                      </Button>
                      <Button variant="outline" size="sm" asChild>
                        <Link href="/super-admin/schools">Customize</Link>
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
