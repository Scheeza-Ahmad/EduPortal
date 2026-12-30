'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loading } from '@/components/shared/Loading';
import { ErrorState } from '@/components/shared/ErrorState';
import { EmptyState } from '@/components/shared/EmptyState';
import { formatDay } from '@/lib/dates';

interface Teacher {
  teacherId: string;
  teacherName: string;
  email: string;
  lastLoginAt: string | null;
  classesCount: number;
  activitiesThisMonth: number;
  lastActiveDate: string | null;
  activityStatus: 'active' | 'low' | 'inactive';
  reportStatus: string;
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

export default function CoordinatorTeachersPage() {
  const router = useRouter();
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [reportFilter, setReportFilter] = useState('all');
  const [remindingId, setRemindingId] = useState<string | null>(null);
  const [reminded, setReminded] = useState<Set<string>>(new Set());

  useEffect(() => {
    api
      .get<{ success: boolean; data: { teachers: Teacher[] } }>('/api/coordinator/teachers')
      .then((res) => setTeachers(res.data.data.teachers))
      .catch(() => setError('Failed to load teachers.'))
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(
    () =>
      teachers.filter((t) => {
        if (statusFilter !== 'all' && t.activityStatus !== statusFilter) return false;
        if (reportFilter !== 'all' && t.reportStatus !== reportFilter) return false;
        return true;
      }),
    [teachers, statusFilter, reportFilter]
  );

  async function handleRemind(teacherId: string) {
    setRemindingId(teacherId);
    try {
      await api.post(`/api/coordinator/teachers/${teacherId}/remind`);
      setReminded((prev) => new Set(prev).add(teacherId));
    } catch {
      setError('Failed to send reminder.');
    } finally {
      setRemindingId(null);
    }
  }

  if (loading) return <Loading />;
  if (error) return <ErrorState message={error} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl font-semibold">Wing Teachers</h1>
        <div className="flex flex-wrap gap-3">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger aria-label="Activity status" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="low">Low</SelectItem>
              <SelectItem value="inactive">Inactive</SelectItem>
            </SelectContent>
          </Select>
          <Select value={reportFilter} onValueChange={setReportFilter}>
            <SelectTrigger aria-label="Report status" className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Report Statuses</SelectItem>
              <SelectItem value="none">Not Started</SelectItem>
              <SelectItem value="draft">Draft</SelectItem>
              <SelectItem value="submitted">Submitted</SelectItem>
              <SelectItem value="reviewed">Reviewed</SelectItem>
              <SelectItem value="forwarded">Forwarded</SelectItem>
              <SelectItem value="approved">Approved</SelectItem>
              <SelectItem value="rejected">Rejected</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="No teachers match these filters" hint="Choose All in one of the filters to see more." />
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Classes</TableHead>
                <TableHead>Activities</TableHead>
                <TableHead>Last Login</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Report Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((t) => (
                <TableRow key={t.teacherId}>
                  <TableCell className="font-medium">{t.teacherName}</TableCell>
                  <TableCell className="text-muted-foreground">{t.email}</TableCell>
                  <TableCell>{t.classesCount}</TableCell>
                  <TableCell>{t.activitiesThisMonth}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {t.lastLoginAt ? formatDay(t.lastLoginAt) : '—'}
                  </TableCell>
                  <TableCell>
                    <StatusPill status={t.activityStatus} />
                  </TableCell>
                  <TableCell className="text-muted-foreground">{t.reportStatus}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button variant="outline" size="sm" onClick={() => router.push(`/coordinator/teachers/${t.teacherId}`)}>
                        View Details
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={remindingId === t.teacherId || reminded.has(t.teacherId)}
                        onClick={() => handleRemind(t.teacherId)}
                      >
                        {reminded.has(t.teacherId)
                          ? 'Reminded'
                          : remindingId === t.teacherId
                            ? 'Sending...'
                            : 'Send Reminder'}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
