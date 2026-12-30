'use client';

import useSWR from 'swr';
import Link from 'next/link';
import { fetcher } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorState } from '@/components/shared/ErrorState';
import { formatRelativeDay, daysFromToday, formatDateTime } from '@/lib/dates';
import { CHART } from '@/lib/chartTheme';
import { BADGE_INFO, BadgeType } from '@/lib/badges';
import { TodayPanel, TodayRow } from '@/components/shared/TodayPanel';
import { StatCard } from '@/components/shared/StatCard';
import { BreakdownBar } from '@/components/shared/BreakdownBar';
import { LoadingDashboard } from '@/components/shared/Loading';

interface AttendanceStatusCounts {
  present: number;
  absent: number;
  late: number;
  leave: number;
  half_day: number;
}

const ATTENDANCE_PARTS: { key: keyof AttendanceStatusCounts; name: string; color: string }[] = [
  { key: 'present', name: 'Present', color: CHART.good },
  { key: 'absent', name: 'Absent', color: CHART.bad },
  { key: 'late', name: 'Late', color: CHART.due },
  { key: 'leave', name: 'Leave', color: CHART.info },
  { key: 'half_day', name: 'Half Day', color: CHART.other },
];

interface ActivityRow {
  id: string;
  title: string;
  dueDate: string;
  subject: { id: string; name: string };
}

interface GradeRow {
  id: string;
  subject: string;
  activityTitle: string;
  marks: number;
  totalMarks: number;
  gradedAt: string;
}

interface BadgeRow {
  id: string;
  type: BadgeType;
  awardedAt: string;
}

interface Dashboard {
  pendingActivities: ActivityRow[];
  upcomingDeadlines: ActivityRow[];
  recentGrades: GradeRow[];
  attendanceRate: number;
  badges: BadgeRow[];
}

interface SubjectCard {
  id: string;
  name: string;
  creditHours: number;
  teacher: { id: string; name: string } | null;
}

export default function StudentDashboardPage() {
  // Fix 3 — SWR instead of useEffect+useState: cached, deduped, and kept
  // fresh with a background refresh instead of a full reload each visit.
  const { data, error, isLoading, mutate } = useSWR<Dashboard>('/api/student/dashboard', fetcher, {
    refreshInterval: 120000,
  });
  const { data: subjectsData } = useSWR<{ subjects: SubjectCard[] }>('/api/student/subjects', fetcher);
  const { data: attendanceData } = useSWR<{ statusCounts: AttendanceStatusCounts }>(
    '/api/student/attendance',
    fetcher
  );

  const subjects = subjectsData?.subjects ?? [];
  const attendanceCounts = attendanceData?.statusCounts ?? null;

  if (isLoading) return <LoadingDashboard figures={3} />;
  if (error) return <ErrorState message="Failed to load dashboard." onRetry={() => mutate()} />;
  if (!data) return null;

  return (
    <div className="space-y-6">
      <Today pending={data.pendingActivities} />

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <StatCard label="Work to hand in" value={String(data.pendingActivities.length)} />
        <StatCard label="Attendance this month" value={`${data.attendanceRate}%`} />
        <StatCard label="Badges" value={String(data.badges.length)} />
      </div>

      {subjects.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">My Subjects</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {subjects.map((s) => (
                <Link key={s.id} href={`/student/subjects/${s.id}`} className="block">
                  <div className="rounded-md border p-3 text-sm transition-colors hover:bg-muted">
                    <p className="font-medium">{s.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {s.teacher ? s.teacher.name : 'No teacher assigned'} · {s.creditHours} periods/week
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {attendanceCounts && Object.values(attendanceCounts).some((v) => v > 0) && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Attendance This Month</CardTitle>
            </CardHeader>
            <CardContent>
              <BreakdownBar
                unit="attendance marks"
                parts={ATTENDANCE_PARTS.map((p) => ({ label: p.name, value: attendanceCounts[p.key], color: p.color }))}
              />
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent Grades</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.recentGrades.length === 0 ? (
              <p className="text-sm text-muted-foreground">No grades yet.</p>
            ) : (
              data.recentGrades.map((g) => (
                <div key={g.id} className="flex items-center justify-between text-sm">
                  <span>
                    {g.activityTitle} <span className="text-muted-foreground">({g.subject})</span>
                  </span>
                  <span className="text-muted-foreground">
                    {g.marks} / {g.totalMarks}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">My Badges</CardTitle>
        </CardHeader>
        <CardContent>
          {data.badges.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No badges yet — keep submitting on time and attending class!
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {data.badges.map((b) => (
                <Badge key={b.id} variant="secondary">
                  {BADGE_INFO[b.type].label}
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** What is due next. */
function Today({ pending }: { pending: ActivityRow[] }) {
  const next = pending[0];
  return (
    <TodayPanel
      title={next ? `${next.title} is due ${formatRelativeDay(next.dueDate)}` : 'You have nothing to hand in'}
      summary={next ? undefined : 'New work from your teachers will appear here.'}
    >
      {next && (
        <ul>
          {pending.slice(0, 5).map((a) => (
            <TodayRow key={a.id} href={`/student/subjects/${a.subject.id}`} label={a.title} detail={a.subject.name}>
              <span className={daysFromToday(a.dueDate) <= 1 ? 'font-medium text-warning-ink' : 'text-muted-foreground'}>
                {formatDateTime(a.dueDate)}
              </span>
            </TodayRow>
          ))}
        </ul>
      )}
    </TodayPanel>
  );
}
