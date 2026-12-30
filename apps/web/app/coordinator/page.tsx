'use client';

import useSWR from 'swr';
import { useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';
import { fetcher } from '@/lib/api';
import { Recharts } from '@/components/recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ErrorState } from '@/components/shared/ErrorState';
import { StatCard } from '@/components/shared/StatCard';
import { formatDay, formatMonth, formatRelativeDay } from '@/lib/dates';
import { TodayPanel, TodayRow } from '@/components/shared/TodayPanel';
import { BreakdownBar } from '@/components/shared/BreakdownBar';
import { LoadingDashboard } from '@/components/shared/Loading';
import { AlertCircle, LucideIcon, TrendingDown, UserX } from 'lucide-react';
import { CHART, chartAxis, chartGrid, chartTooltip, chartValueAxis } from '@/lib/chartTheme';

// Fix 7 — recharts kept out of the initial bundle; loaded client-side only
// when this dashboard is actually visited.

interface Stats {
  totalTeachers: number;
  totalStudents: number;
  totalClasses: number;
  activitiesThisMonth: number;
  submissionRate: number;
  attendanceRate: number;
  pendingReports: number;
  atRiskStudents: number;
}

interface TeacherActivity {
  teacherId: string;
  teacherName: string;
  classesCount: number;
  activitiesThisMonth: number;
  lastActiveDate: string | null;
  activityStatus: 'active' | 'low' | 'inactive';
  reportStatus: string;
}

interface RecentReport {
  id: string;
  teacherName: string;
  monthYear: string;
  status: string;
}

interface ReportToReview {
  id: string;
  teacherName: string;
  monthYear: string;
  submittedAt: string;
}

interface Alert {
  type: string;
  message: string;
}

interface AttendanceTrendPoint {
  weekLabel: string;
  attendanceRate: number | null;
}

interface AtRiskByClass {
  classLabel: string;
  count: number;
}

interface Dashboard {
  wing: 'junior' | 'senior';
  wingLabel: string;
  stats: Stats;
  teacherActivity: TeacherActivity[];
  reportsToReview: ReportToReview[];
  recentReports: RecentReport[];
  alerts: Alert[];
  attendanceTrend: AttendanceTrendPoint[];
  atRiskByClass: AtRiskByClass[];
}

const REPORT_STATUSES = [
  { status: 'approved', label: 'Approved', color: CHART.good },
  { status: 'forwarded', label: 'Forwarded', color: CHART.info },
  { status: 'reviewed', label: 'Reviewed', color: CHART.other },
  { status: 'submitted', label: 'Submitted', color: CHART.due },
  { status: 'draft', label: 'Draft', color: CHART.neutral },
  { status: 'rejected', label: 'Sent back', color: CHART.bad },
];

const ALERT_ICON: Record<string, LucideIcon> = {
  inactive_teacher: UserX,
  low_attendance: TrendingDown,
};

function shortName(name: string): string {
  const parts = name.split(' ');
  return parts.length > 1 ? `${parts[0]} ${parts[1][0]}.` : name;
}

export default function CoordinatorDashboardPage() {
  const router = useRouter();
  // Fix 3 — SWR instead of useEffect+useState.
  const { data, error, isLoading, mutate } = useSWR<Dashboard>('/api/coordinator/dashboard', fetcher);

  if (isLoading) return <LoadingDashboard figures={6} />;
  if (error) return <ErrorState message="Failed to load dashboard." onRetry={() => mutate()} />;
  if (!data) return null;

  const teacherChartData = data.teacherActivity.map((t) => ({
    name: shortName(t.teacherName),
    activities: t.activitiesThisMonth,
  }));

  const reportParts = REPORT_STATUSES.map(({ status, label, color }) => ({
    label,
    color,
    value: data.recentReports.filter((r) => r.status === status).length,
  })).filter((p) => p.value > 0);
  // Reports to review have their own place at the top of the page.
  const alerts = data.alerts.filter((a) => a.type !== 'pending_report');

  return (
    <div className="space-y-6">
      <Today data={data} />

      {/* Row 2 — Stats cards */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
        <StatCard label="Total Teachers" value={String(data.stats.totalTeachers)} />
        <StatCard label="Total Students" value={String(data.stats.totalStudents)} />
        <StatCard label="Total Classes" value={String(data.stats.totalClasses)} />
        <StatCard label="Activities This Month" value={String(data.stats.activitiesThisMonth)} />
        <StatCard label="Submission Rate" value={`${data.stats.submissionRate}%`} />
        <StatCard label="Pending Reports" value={String(data.stats.pendingReports)} />
      </div>

      {/* Row 3 — Teacher activity + report status donut */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle className="text-base">Teacher Activity — This Month</CardTitle>
          </CardHeader>
          <CardContent className={cn(teacherChartData.length > 0 && 'h-72')}>
            {teacherChartData.length === 0 ? (
              <p className="text-sm text-muted-foreground">No teachers in this wing yet.</p>
            ) : (
              <Recharts>
                {({
                  ResponsiveContainer,
                  Bar,
                  BarChart,
                  CartesianGrid,
                  Tooltip,
                  XAxis,
                  YAxis,
                }) => (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={teacherChartData}>
                      <CartesianGrid {...chartGrid} />
                      <XAxis dataKey="name" {...chartAxis} />
                      <YAxis {...chartValueAxis} allowDecimals={false} />
                      <Tooltip {...chartTooltip} />
                      <Bar dataKey="activities" name="Activities" fill={CHART.main} radius={[4, 4, 0, 0]} maxBarSize={48} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </Recharts>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Latest Monthly Reports</CardTitle>
          </CardHeader>
          <CardContent>
            {reportParts.length === 0 ? (
              <p className="text-sm text-muted-foreground">No reports yet.</p>
            ) : (
              <BreakdownBar parts={reportParts} unit="reports" />
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 4 — Attendance trend + at-risk by class */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Wing Attendance Trend</CardTitle>
          </CardHeader>
          <CardContent className={cn(data.attendanceTrend.some((w) => w.attendanceRate !== null) && 'h-72')}>
            {data.attendanceTrend.every((w) => w.attendanceRate === null) ? (
              <p className="text-sm text-muted-foreground">No attendance data yet.</p>
            ) : (
              <Recharts>
                {({
                  ResponsiveContainer,
                  CartesianGrid,
                  Line,
                  LineChart,
                  ReferenceLine,
                  Tooltip,
                  XAxis,
                  YAxis,
                }) => (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data.attendanceTrend}>
                      <CartesianGrid {...chartGrid} />
                      <XAxis dataKey="weekLabel" {...chartAxis} />
                      <YAxis {...chartValueAxis} domain={[0, 100]} unit="%" />
                      <Tooltip {...chartTooltip} formatter={(v: number) => `${v}%`} />
                      <ReferenceLine
                        y={75}
                        stroke={CHART.bad}
                        strokeDasharray="4 4"
                        label={{ value: 'Target 75%', position: 'insideBottomLeft', fontSize: 12, fill: 'var(--muted-foreground)' }}
                      />
                      <Line
                        type="monotone"
                        dataKey="attendanceRate"
                        name="Attendance"
                        stroke={CHART.main}
                        strokeWidth={2}
                        dot={{ r: 4, fill: CHART.main, stroke: 'var(--card)', strokeWidth: 2 }}
                        connectNulls
                      />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </Recharts>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">At-Risk Students by Class</CardTitle>
          </CardHeader>
          <CardContent className={cn(data.atRiskByClass.length > 0 && 'h-72')}>
            {data.atRiskByClass.length === 0 ? (
              <p className="text-sm text-muted-foreground">No classes yet.</p>
            ) : (
              <Recharts>
                {({ ResponsiveContainer, Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis }) => (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.atRiskByClass}>
                      <CartesianGrid {...chartGrid} />
                      <XAxis dataKey="classLabel" {...chartAxis} />
                      <YAxis {...chartValueAxis} allowDecimals={false} />
                      <Tooltip {...chartTooltip} />
                      <Bar dataKey="count" name="At-risk students" fill={CHART.bad} radius={[4, 4, 0, 0]} maxBarSize={48} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </Recharts>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 5 — Teacher status table + recent alerts */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Teacher Status</CardTitle>
          </CardHeader>
          <CardContent>
            {data.teacherActivity.length === 0 ? (
              <p className="text-sm text-muted-foreground">No teachers in this wing yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th className="py-1 pr-2">Teacher</th>
                      <th className="py-1 pr-2">Classes</th>
                      <th className="py-1 pr-2">Activities</th>
                      <th className="py-1 pr-2">Last Active</th>
                      <th className="py-1 pr-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.teacherActivity.map((t) => (
                      <tr
                        key={t.teacherId}
                        className="cursor-pointer border-b last:border-0 hover:bg-muted/40"
                        onClick={() => router.push(`/coordinator/teachers/${t.teacherId}`)}
                      >
                        <td className="py-1.5 pr-2 font-medium">{t.teacherName}</td>
                        <td className="py-1.5 pr-2 text-muted-foreground">{t.classesCount}</td>
                        <td className="py-1.5 pr-2">{t.activitiesThisMonth}</td>
                        <td className="py-1.5 pr-2 text-muted-foreground">
                          {t.lastActiveDate ? formatDay(t.lastActiveDate) : '—'}
                        </td>
                        <td className="py-1.5 pr-2">
                          <StatusPill status={t.activityStatus} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent Alerts</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {alerts.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing needs your attention.</p>
            ) : (
              alerts.map((a, i) => {
                const Icon = ALERT_ICON[a.type] ?? AlertCircle;
                return (
                  <div key={i} className="flex items-start gap-2 rounded-md border p-2 text-sm">
                    <Icon className="mt-0.5 h-4 w-4 shrink-0 text-warning-ink" aria-hidden="true" />
                    <span>{a.message}</span>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

/** Reports that wait for a decision, and who still has to send one. */
function Today({ data }: { data: Dashboard }) {
  const reports = data.reportsToReview;
  const missing = data.teacherActivity.filter((t) => t.reportStatus === 'none' || t.reportStatus === 'draft').length;
  const title =
    reports.length === 0
      ? 'No reports to review'
      : reports.length === 1
        ? '1 monthly report waits for your review'
        : `${reports.length} monthly reports wait for your review`;

  return (
    <TodayPanel title={title} summary={data.wingLabel}>
      <ul>
        {reports.slice(0, 5).map((r) => (
          <TodayRow key={r.id} href="/coordinator/reports" label={r.teacherName} detail={formatMonth(r.monthYear)}>
            <span className="text-muted-foreground">Sent {formatRelativeDay(r.submittedAt)}</span>
          </TodayRow>
        ))}
        <TodayRow href="/coordinator/teachers" label="Teachers without a report this month">
          <Badge variant="outline">
            {missing} of {data.teacherActivity.length}
          </Badge>
        </TodayRow>
      </ul>
    </TodayPanel>
  );
}

function StatusPill({ status }: { status: 'active' | 'low' | 'inactive' }) {
  const style =
    status === 'active'
      ? 'bg-success-soft text-success-ink'
      : status === 'low'
        ? 'bg-warning-soft text-warning-ink'
        : 'bg-destructive-soft text-destructive-ink';
  return <Badge variant="outline" className={style}>{status.toUpperCase()}</Badge>;
}
