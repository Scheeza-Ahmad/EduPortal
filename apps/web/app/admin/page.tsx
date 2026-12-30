'use client';

import { useState } from 'react';
import useSWR from 'swr';
import { AxiosError } from 'axios';
import { cn } from '@/lib/utils';
import { api, fetcher } from '@/lib/api';
import { Recharts } from '@/components/recharts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useTranslation } from '@/lib/useTranslation';
import { useFeatures } from '@/lib/FeaturesContext';
import type { TranslationKey } from '@/lib/translations';
import { ErrorState } from '@/components/shared/ErrorState';
import { Loading, LoadingDashboard } from '@/components/shared/Loading';
import { formatDay, formatMonth } from '@/lib/dates';
import { TodayPanel, TodayRow } from '@/components/shared/TodayPanel';
import { StatCard } from '@/components/shared/StatCard';
import { BreakdownBar } from '@/components/shared/BreakdownBar';
import { CHART, chartAxis, chartGrid, chartTooltip, chartValueAxis } from '@/lib/chartTheme';

// Fix 7 — recharts is a heavy dependency; loading it only on the client,
// only for this dashboard, keeps it out of the initial bundle everywhere else.

// Fix 4 — everything below comes from ONE call to /api/admin/dashboard
// instead of separate stats / stats-trend / subjects-demand requests.
interface TodayAttendance {
  schoolDay: boolean;
  counts: Record<'present' | 'late' | 'half_day' | 'absent' | 'leave', number>;
  classes: number;
  notMarked: string[];
}

interface DashboardData {
  today: TodayAttendance;
  stats: {
    students: number;
    teachers: number;
    classes: number;
    activities: number;
    attendance: number;
  };
  recentAnnouncements: { id: string; title: string; author: { name: string } }[];
  upcomingCalendar: { id: string; title: string; type: string; date: string }[];
  atRiskCount: number;
  pendingLeaves: number;
  chartData: {
    byClass: { classLabel: string; studentCount: number }[];
    attendanceTrend: { weekLabel: string; attendanceRate: number | null }[];
  };
}

const STAT_CARDS: { key: keyof DashboardData['stats']; translationKey: TranslationKey; suffix?: string }[] = [
  { key: 'students', translationKey: 'totalStudents' },
  { key: 'teachers', translationKey: 'totalTeachers' },
  { key: 'classes', translationKey: 'totalClasses' },
  { key: 'activities', translationKey: 'totalActivities' },
  { key: 'attendance', translationKey: 'attendanceRate', suffix: '%' },
];

interface SubjectDemand {
  wing: 'junior' | 'senior';
  subjectName: string;
  sectionsNeeding: number;
  assignedCount: number;
  poolTeacherCount: number;
  shortage: number;
}

interface WingReport {
  id: string;
  wing: 'junior' | 'senior';
  monthYear: string;
  status: string;
  notes: string | null;
  submittedAt: string;
  coordinator: { name: string; email: string };
}

function getErrorMessage(err: unknown, fallback: string): string {
  const axiosErr = err as AxiosError<{ error?: string }>;
  return axiosErr.response?.data?.error ?? fallback;
}

export default function AdminDashboardPage() {
  const { t } = useTranslation();
  const { hasFeature } = useFeatures();
  const { data, error, isLoading, mutate } = useSWR<DashboardData>('/api/admin/dashboard', fetcher, {
    refreshInterval: 60000, // keep pending-leave/at-risk counts reasonably fresh without polling hard
  });

  if (isLoading) return <LoadingDashboard figures={5} />;

  if (error || !data) {
    return (
      <ErrorState message={`Failed to load. ${getErrorMessage(error, 'Unknown error')}`} onRetry={() => mutate()} />
    );
  }

  return (
    <div className="space-y-6">
      <Today data={data} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        {STAT_CARDS.map(({ key, translationKey, suffix }) => (
          <StatCard key={key} label={t(translationKey)} value={`${data.stats[key] ?? 0}${suffix ?? ''}`} />
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Attendance Trend (Last 6 Weeks)</CardTitle>
          </CardHeader>
          <CardContent className={cn(data.chartData.attendanceTrend.some((w) => w.attendanceRate !== null) && 'h-64')}>
            {data.chartData.attendanceTrend.every((w) => w.attendanceRate === null) ? (
              <p className="text-sm text-muted-foreground">No attendance data yet.</p>
            ) : (
              <Recharts>
                {({
                  ResponsiveContainer,
                  CartesianGrid,
                  Line,
                  LineChart,
                  Tooltip,
                  XAxis,
                  YAxis,
                }) => (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data.chartData.attendanceTrend}>
                      <CartesianGrid {...chartGrid} />
                      <XAxis dataKey="weekLabel" {...chartAxis} />
                      <YAxis {...chartValueAxis} domain={[0, 100]} unit="%" />
                      <Tooltip {...chartTooltip} formatter={(v: number) => `${v}%`} />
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
            <CardTitle className="text-base">Students by Class</CardTitle>
          </CardHeader>
          <CardContent className={cn(data.chartData.byClass.length > 0 && 'h-64')}>
            {data.chartData.byClass.length === 0 ? (
              <p className="text-sm text-muted-foreground">No classes yet.</p>
            ) : (
              <Recharts>
                {({ ResponsiveContainer, Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis }) => (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.chartData.byClass}>
                      <CartesianGrid {...chartGrid} />
                      <XAxis dataKey="classLabel" {...chartAxis} />
                      <YAxis {...chartValueAxis} allowDecimals={false} />
                      <Tooltip {...chartTooltip} />
                      <Bar dataKey="studentCount" name="Students" fill={CHART.main} radius={[4, 4, 0, 0]} maxBarSize={48} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </Recharts>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent Announcements</CardTitle>
          </CardHeader>
          <CardContent>
            {data.recentAnnouncements.length === 0 ? (
              <p className="text-sm text-muted-foreground">No announcements yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {data.recentAnnouncements.map((a) => (
                  <li key={a.id} className="flex items-center justify-between">
                    <span>{a.title}</span>
                    <span className="text-xs text-muted-foreground">{a.author.name}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Upcoming Calendar</CardTitle>
          </CardHeader>
          <CardContent>
            {data.upcomingCalendar.length === 0 ? (
              <p className="text-sm text-muted-foreground">No upcoming events.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {data.upcomingCalendar.map((d) => (
                  <li key={d.id} className="flex items-center justify-between">
                    <span>{d.title}</span>
                    <span className="text-xs text-muted-foreground">
                      {formatDay(d.date)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <SubjectTeacherDemandSection />

      {/* The wing-reports endpoint answers 403 when coordinators are off;
          don't call it (and show an error card) for a feature the school
          doesn't use. */}
      {hasFeature('featureCoordinator') && <CoordinatorReportsSection />}
    </div>
  );
}

/** Today's attendance first, then what is waiting for a decision. */
function Today({ data }: { data: DashboardData }) {
  const { hasFeature } = useFeatures();
  const { schoolDay, counts, classes, notMarked } = data.today;
  const marked = classes - notMarked.length;
  const anyMark = Object.values(counts).some((n) => n > 0);

  let title = `Attendance is marked in ${marked} of ${classes} classes`;
  if (!hasFeature('featureAttendance')) title = 'Today at your school';
  else if (classes === 0) title = 'No classes with students yet';
  else if (marked === 0) title = schoolDay ? 'No class has marked attendance yet' : 'No school today';
  else if (notMarked.length === 0) title = 'Every class has marked attendance';

  const waiting = notMarked.length > 0 && marked > 0 ? `Still to mark: ${notMarked.join(', ')}.` : undefined;

  return (
    <TodayPanel title={title} summary={hasFeature('featureAttendance') ? waiting : undefined}>
      {hasFeature('featureAttendance') && anyMark && (
        <div className="mb-5">
          <BreakdownBar
            unit="students marked"
            parts={[
              { label: 'Present', value: counts.present, color: CHART.good },
              { label: 'Late', value: counts.late, color: CHART.due },
              { label: 'Half day', value: counts.half_day, color: CHART.other },
              { label: 'Leave', value: counts.leave, color: CHART.info },
              { label: 'Absent', value: counts.absent, color: CHART.bad },
            ]}
          />
        </div>
      )}
      <ul>
        {hasFeature('featureLeaveRequests') && (
          <TodayRow href="/admin/leave-requests" label="Leave requests waiting">
            <Badge variant={data.pendingLeaves > 0 ? 'destructive' : 'outline'}>{data.pendingLeaves}</Badge>
          </TodayRow>
        )}
        {hasFeature('featureAiInsights') && (
          <TodayRow href="/admin/at-risk" label="At-risk students">
            <Badge variant={data.atRiskCount > 0 ? 'destructive' : 'outline'}>{data.atRiskCount}</Badge>
          </TodayRow>
        )}
      </ul>
    </TodayPanel>
  );
}

/** Shows, per wing, how many teachers each subject needs (based on how many
 * sections currently offer it) versus how many teachers actually have it in
 * their pool, so admin can see shortages. */
function SubjectTeacherDemandSection() {
  const { data, isLoading } = useSWR<{ demand: SubjectDemand[] }>('/api/admin/subjects/demand', fetcher);
  const demand = data?.demand ?? [];

  const junior = demand.filter((d) => d.wing === 'junior');
  const senior = demand.filter((d) => d.wing === 'senior');

  function renderWingTable(rows: SubjectDemand[], label: string) {
    return (
      <div className="space-y-2">
        <p className="text-sm font-medium">{label}</p>
        {rows.length === 0 ? (
          <p className="text-xs text-muted-foreground">No subjects defined for this wing yet.</p>
        ) : (
          <div className="space-y-1">
            {rows.map((d) => (
              <div key={d.subjectName} className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                <span>{d.subjectName}</span>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span>{d.sectionsNeeding} section(s)</span>
                  <span>{d.poolTeacherCount} teacher(s) available</span>
                  {d.shortage > 0 ? (
                    <Badge variant="destructive" className="text-xs">
                      Short {d.shortage}
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-xs">
                      OK
                    </Badge>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Subject Teacher Demand</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading ? (
          <Loading plain />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {renderWingTable(junior, 'Junior Wing (1-5)')}
            {renderWingTable(senior, 'Senior Wing (6-10)')}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function CoordinatorReportsSection() {
  const { data, isLoading, error, mutate } = useSWR<{ reports: WingReport[] }>('/api/admin/wing-reports', fetcher);
  const [comments, setComments] = useState<Record<string, string>>({});
  const [actingId, setActingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const reports = data?.reports ?? [];
  const pending = reports.filter((r) => r.status === 'submitted');

  async function handleDecision(report: WingReport, decision: 'approve' | 'reject') {
    setActingId(report.id);
    setActionError(null);
    try {
      await api.patch(`/api/admin/wing-reports/${report.id}/${decision}`, {
        adminComment: comments[report.id] || undefined,
      });
      await mutate();
    } catch (err) {
      setActionError(getErrorMessage(err, 'Failed to update wing report.'));
    } finally {
      setActingId(null);
    }
  }

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">Coordinator Reports</CardTitle>
        {pending.length > 0 && <Badge variant="destructive">{pending.length} pending</Badge>}
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Loading plain />
        ) : error ? (
          <ErrorState message="Failed to load wing reports." onRetry={() => mutate()} />
        ) : pending.length === 0 ? (
          <p className="text-sm text-muted-foreground">No wing reports awaiting review.</p>
        ) : (
          <div className="space-y-4">
            {actionError && (
              <p className="text-sm text-destructive" role="alert">
                {actionError}
              </p>
            )}
            {pending.map((r) => (
              <div key={r.id} className="space-y-3 rounded-md border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-medium capitalize">{r.wing} Wing</span>
                    <span className="text-sm text-muted-foreground"> — {formatMonth(r.monthYear)}</span>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    Submitted by {r.coordinator.name} on {formatDay(r.submittedAt)}
                  </span>
                </div>
                {r.notes && <p className="text-sm text-muted-foreground">Notes: {r.notes}</p>}
                <Textarea
                  placeholder="Comment (optional)"
                  value={comments[r.id] ?? ''}
                  onChange={(e) => setComments((c) => ({ ...c, [r.id]: e.target.value }))}
                />
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={actingId === r.id}
                    onClick={() => handleDecision(r, 'approve')}
                  >
                    {actingId === r.id ? 'Saving...' : 'Approve'}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={actingId === r.id}
                    onClick={() => handleDecision(r, 'reject')}
                  >
                    {actingId === r.id ? 'Saving...' : 'Request Changes'}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
