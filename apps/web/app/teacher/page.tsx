'use client';

import useSWR from 'swr';
import Link from 'next/link';
import { codeToWords } from '@/lib/utils';
import { fetcher } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorState } from '@/components/shared/ErrorState';
import { formatDateTime, formatDay, formatDayRange, formatMonth } from '@/lib/dates';
import { TodayPanel, TodayRow } from '@/components/shared/TodayPanel';
import { LoadingDashboard } from '@/components/shared/Loading';

interface SubjectWithClass {
  id: string;
  name: string;
  class: { id: string; number: number; section: string };
}

interface AttendanceToday {
  subjectId: string;
  subjectName: string;
  classLabel: string;
  marked: boolean;
}

interface TodaySlot {
  id: string;
  subjectId: string;
  startTime: string;
  endTime: string;
  room: string | null;
}

interface UngradedActivity {
  id: string;
  title: string;
  subjectName: string;
  classLabel: string;
  count: number;
}

interface UpcomingActivity {
  id: string;
  title: string;
  dueDate: string;
  totalMarks: number;
  subject: { id: string; name: string };
}

interface RecentAction {
  id: string;
  action: string;
  createdAt: string;
}

interface ClassCard {
  id: string;
  number: number;
  section: string;
  wing: 'junior' | 'senior' | 'both';
}

interface Dashboard {
  mySubjects: SubjectWithClass[];
  ungradedSubmissionsCount: number;
  ungradedActivities: UngradedActivity[];
  attendanceToday: AttendanceToday[];
  todaySlots: TodaySlot[];
  upcomingDueDates: UpcomingActivity[];
  recentActivity: RecentAction[];
}

interface FeeDefaulter {
  studentName: string;
  className: number | null;
  section: string | null;
  totalDue: number;
  status: 'unpaid' | 'overdue';
}

interface LeaveRequestRow {
  id: string;
  studentName: string;
  classLabel: string;
  startDate: string;
  endDate: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
}

export default function TeacherDashboardPage() {
  // Fix 3 — SWR instead of useEffect+useState: cached across navigations,
  // deduped across re-renders, and kept fresh with a background refresh
  // instead of a full loading spinner every time the page is revisited.
  const { data, error, isLoading, mutate } = useSWR<Dashboard>('/api/teacher/dashboard', fetcher, {
    refreshInterval: 60000,
  });
  const { data: defaultersData } = useSWR<{ monthYear: string; defaulters: FeeDefaulter[] }>(
    '/api/teacher/fee-defaulters',
    fetcher
  );
  const { data: leaveData } = useSWR<{ requests: LeaveRequestRow[] }>(
    '/api/teacher/leave-requests?status=pending',
    fetcher
  );
  const { data: classesData } = useSWR<{ classes: ClassCard[] }>('/api/teacher/classes', fetcher);

  const defaulters = defaultersData?.defaulters ?? [];
  const defaultersMonth = defaultersData?.monthYear ?? '';
  const pendingLeaveRequests = leaveData?.requests ?? [];
  const classes = classesData?.classes ?? [];

  if (isLoading) return <LoadingDashboard figures={3} />;
  if (error) return <ErrorState message="Failed to load dashboard." onRetry={() => mutate()} />;
  if (!data) return null;

  return (
    <div className="space-y-6">
      <Today data={data} />

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">Work to Grade</CardTitle>
          {data.ungradedSubmissionsCount > 0 && <Badge variant="destructive">{data.ungradedSubmissionsCount}</Badge>}
        </CardHeader>
        <CardContent>
          {data.ungradedActivities.length === 0 ? (
            <p className="text-sm text-muted-foreground">Everything handed in so far is graded.</p>
          ) : (
            <ul>
              {data.ungradedActivities.map((a) => (
                <TodayRow
                  key={a.id}
                  href={`/teacher/activities/${a.id}/submissions`}
                  label={a.title}
                  detail={`${a.subjectName}, Class ${a.classLabel}`}
                >
                  <span className="text-muted-foreground">{a.count} to grade</span>
                </TodayRow>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {classes.length > 0 && (
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">My Classes</CardTitle>
            <Link href="/teacher/classes" className="text-sm text-primary hover:underline">
              View all
            </Link>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {classes.map((c) => (
                <Link key={c.id} href={`/teacher/classes/${c.id}`} className="block">
                  <div className="flex items-center justify-between rounded-md border p-3 text-sm transition-colors hover:bg-muted">
                    <span className="font-medium">
                      Class {c.number}-{c.section}
                    </span>
                    <Badge variant="outline" className="capitalize">
                      {c.wing}
                    </Badge>
                  </div>
                </Link>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Upcoming Due Dates (next 7 days)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.upcomingDueDates.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing due this week.</p>
            ) : (
              data.upcomingDueDates.map((a) => (
                <div key={a.id} className="flex items-center justify-between text-sm">
                  <span>
                    {a.title}{' '}
                    <span className="text-muted-foreground">({a.subject.name})</span>
                  </span>
                  <span className="text-muted-foreground">
                    {formatDay(a.dueDate)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent Activity</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.recentActivity.length === 0 ? (
              <p className="text-sm text-muted-foreground">No recent activity.</p>
            ) : (
              data.recentActivity.map((entry) => (
                <div key={entry.id} className="flex items-center justify-between text-sm">
                  <span>{codeToWords(entry.action)}</span>
                  <span className="text-muted-foreground">
                    {formatDateTime(entry.createdAt)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Fee Defaulters{defaultersMonth ? ` — ${formatMonth(defaultersMonth)}` : ''}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {defaulters.length === 0 ? (
            <p className="text-sm text-muted-foreground">Every fee is paid this month.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="py-1 pr-2">Student</th>
                    <th className="py-1 pr-2">Class</th>
                    <th className="py-1 pr-2">Total Due</th>
                    <th className="py-1 pr-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {defaulters.map((d, i) => (
                    <tr key={i} className="border-b last:border-0">
                      <td className="py-1.5 pr-2 font-medium">{d.studentName}</td>
                      <td className="py-1.5 pr-2 text-muted-foreground">
                        {d.className != null ? `${d.className}-${d.section}` : '—'}
                      </td>
                      <td className="py-1.5 pr-2">PKR {d.totalDue.toLocaleString()}</td>
                      <td className="py-1.5 pr-2">
                        <Badge variant={d.status === 'overdue' ? 'destructive' : 'secondary'}>
                          {d.status.toUpperCase()}
                        </Badge>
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
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">Pending Leave Requests</CardTitle>
          <Link href="/teacher/leave-requests" className="text-sm text-primary hover:underline">
            View all
          </Link>
        </CardHeader>
        <CardContent>
          {pendingLeaveRequests.length === 0 ? (
            <p className="text-sm text-muted-foreground">No pending leave requests.</p>
          ) : (
            <div className="space-y-2">
              {pendingLeaveRequests.slice(0, 5).map((r) => (
                <div key={r.id} className="flex items-center justify-between text-sm">
                  <span>
                    {r.studentName} <span className="text-muted-foreground">({r.classLabel})</span>
                  </span>
                  <span className="text-muted-foreground">
                    {formatDayRange(r.startDate, r.endDate)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** Today's lessons with their attendance. Without a timetable for today it
 * lists the teacher's subjects instead. */
function Today({ data }: { data: Dashboard }) {
  const subjects = new Map(data.attendanceToday.map((a) => [a.subjectId, a]));
  const lessons = data.todaySlots.flatMap((slot) => {
    const subject = subjects.get(slot.subjectId);
    return subject ? [{ ...subject, key: slot.id, detail: [`${slot.startTime}–${slot.endTime}`, slot.room && `Room ${slot.room}`].filter(Boolean).join(', ') }] : [];
  });
  const rows = lessons.length > 0 ? lessons : data.attendanceToday.map((a) => ({ ...a, key: a.subjectId, detail: undefined }));
  const left = rows.filter((r) => !r.marked).length;

  let title = `You have ${lessons.length} ${lessons.length === 1 ? 'lesson' : 'lessons'} today`;
  if (rows.length === 0) title = 'No subjects assigned to you yet';
  else if (lessons.length === 0) title = 'No lessons on your timetable today';

  let summary: string | undefined;
  if (rows.length === 0) summary = 'The school admin assigns subjects. They will appear here.';
  else if (left === 0) summary = 'Attendance is marked for all of them.';
  else if (lessons.length > 0) summary = `Attendance is still to be marked for ${left} of them.`;

  return (
    <TodayPanel title={title} summary={summary}>
      {rows.length > 0 && (
        <ul>
          {rows.map((r) => (
            <TodayRow
              key={r.key}
              href={`/teacher/attendance?subject=${r.subjectId}`}
              label={`${r.subjectName}, Class ${r.classLabel}`}
              detail={r.detail}
            >
              <Badge variant={r.marked ? 'success' : 'outline'}>{r.marked ? 'Marked' : 'Not marked'}</Badge>
            </TodayRow>
          ))}
        </ul>
      )}
    </TodayPanel>
  );
}
