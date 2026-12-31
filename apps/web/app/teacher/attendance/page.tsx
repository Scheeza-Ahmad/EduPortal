'use client';

import { useEffect, useState } from 'react';
import { AxiosError } from 'axios';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { pktTodayKey } from '@/lib/dates';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Loading } from '@/components/shared/Loading';
import { SaveButton } from '@/components/shared/SaveButton';

type Status = 'present' | 'absent' | 'late' | 'leave' | 'half_day';

const STATUS_ORDER: Status[] = ['present', 'absent', 'late', 'leave', 'half_day'];

const STATUS_STYLE: Record<Status, { label: string; solid: string; outline: string }> = {
  present: {
    label: 'Present',
    solid: 'border-success bg-success text-success-foreground hover:bg-success/90 hover:text-success-foreground',
    outline: 'border-success/50 text-success-ink hover:bg-success-soft hover:text-success-ink',
  },
  absent: {
    label: 'Absent',
    solid: 'border-destructive bg-destructive text-destructive-foreground hover:bg-destructive/90 hover:text-destructive-foreground',
    outline: 'border-destructive/50 text-destructive-ink hover:bg-destructive-soft hover:text-destructive-ink',
  },
  late: {
    label: 'Late',
    solid: 'border-warning bg-warning text-warning-foreground hover:bg-warning/90 hover:text-warning-foreground',
    outline: 'border-warning/50 text-warning-ink hover:bg-warning-soft hover:text-warning-ink',
  },
  leave: {
    label: 'Leave',
    solid: 'border-info bg-info text-info-foreground hover:bg-info/90 hover:text-info-foreground',
    outline: 'border-info/50 text-info-ink hover:bg-info-soft hover:text-info-ink',
  },
  half_day: {
    label: 'Half Day',
    solid: 'border-plum bg-plum text-plum-foreground hover:bg-plum/90 hover:text-plum-foreground',
    outline: 'border-plum/50 text-plum-ink hover:bg-plum-soft hover:text-plum-ink',
  },
};

interface SubjectOption {
  id: string;
  name: string;
  class: { number: number; section: string };
}

interface RosterEntry {
  studentId: string;
  name: string;
  rollNo: string;
  status: Status | null;
}

interface ReportEntry {
  studentId: string;
  name: string;
  rollNo: string;
  totalMarked: number;
  percentage: number;
}


export default function AttendancePage() {
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [date, setDate] = useState(pktTodayKey());

  const [roster, setRoster] = useState<RosterEntry[]>([]);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [report, setReport] = useState<ReportEntry[]>([]);
  const [loadingReport, setLoadingReport] = useState(false);

  useEffect(() => {
    api
      .get<{ success: boolean; data: { subjects: SubjectOption[] } }>('/api/teacher/subjects')
      .then((res) => {
        const list = res.data.data.subjects;
        setSubjects(list);
        // The dashboard links to one subject: /teacher/attendance?subject=<id>.
        const asked = new URLSearchParams(window.location.search).get('subject');
        const first = list.find((s) => s.id === asked) ?? list[0];
        if (first) setSelectedSubjectId(first.id);
      })
      .catch(() => setError('Failed to load subjects.'));
  }, []);

  async function loadRoster() {
    if (!selectedSubjectId || !date) return;
    setLoadingRoster(true);
    setError(null);
    setSaveMessage(null);
    try {
      const res = await api.get<{ success: boolean; data: { roster: RosterEntry[] } }>(
        `/api/teacher/attendance/${selectedSubjectId}/${date}`
      );
      // Default anyone unmarked to "present" — teacher flips the exceptions.
      setRoster(res.data.data.roster.map((r) => ({ ...r, status: r.status ?? 'present' })));
    } catch {
      setError('Failed to load roster.');
    } finally {
      setLoadingRoster(false);
    }
  }

  async function loadReport() {
    if (!selectedSubjectId) return;
    setLoadingReport(true);
    try {
      const res = await api.get<{ success: boolean; data: { report: ReportEntry[] } }>(
        `/api/teacher/attendance/report/${selectedSubjectId}`
      );
      setReport(res.data.data.report);
    } catch {
      setReport([]);
    } finally {
      setLoadingReport(false);
    }
  }

  useEffect(() => {
    loadRoster();
    loadReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSubjectId, date]);

  function setStatus(studentId: string, status: Status) {
    setRoster((r) => r.map((entry) => (entry.studentId === studentId ? { ...entry, status } : entry)));
  }

  function markAllPresent() {
    setRoster((r) => r.map((entry) => ({ ...entry, status: 'present' })));
  }

  async function handleSave() {
    setSaving(true);
    setSaveMessage(null);
    setError(null);
    try {
      await api.post('/api/teacher/attendance', {
        subjectId: selectedSubjectId,
        date,
        records: roster.map((r) => ({ studentId: r.studentId, status: r.status ?? 'present' })),
      });
      setSaveMessage('Attendance saved.');
      await loadReport();
    } catch (err) {
      const axiosErr = err as AxiosError<{ error?: string }>;
      setError(axiosErr.response?.data?.error ?? 'Failed to save attendance.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold">Attendance</h1>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-4 pt-5">
          <div className="space-y-2">
            <p className="text-sm font-medium">Subject</p>
            <Select value={selectedSubjectId} onValueChange={setSelectedSubjectId}>
              <SelectTrigger aria-label="Subject" className="w-[220px]">
                <SelectValue placeholder="Select a subject" />
              </SelectTrigger>
              <SelectContent>
                {subjects.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name} (Class {s.class.number}-{s.class.section})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Date</p>
            <Input aria-label="Date" type="date" value={date} max={pktTodayKey()} onChange={(e) => setDate(e.target.value)} />
          </div>

          <Button variant="outline" onClick={markAllPresent} disabled={roster.length === 0}>
            Mark All Present
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">Mark Attendance</CardTitle>
          <SaveButton onClick={handleSave} saving={saving} saved={saveMessage !== null} disabled={roster.length === 0}>
            Save Attendance
          </SaveButton>
        </CardHeader>
        <CardContent>
          {error && <p className="mb-3 text-sm text-destructive">{error}</p>}
          {saveMessage && <p className="mb-3 text-sm text-success-ink">{saveMessage}</p>}

          {loadingRoster ? (
            <Loading plain />
          ) : roster.length === 0 ? (
            <p className="text-sm text-muted-foreground">No students in this class yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Roll No</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {roster.map((entry) => (
                  <TableRow key={entry.studentId}>
                    <TableCell>{entry.rollNo}</TableCell>
                    <TableCell className="font-medium">{entry.name}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {STATUS_ORDER.map((status) => {
                          const isSelected = entry.status === status;
                          const style = STATUS_STYLE[status];
                          return (
                            <Button
                              key={status}
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setStatus(entry.studentId, status)}
                              className={cn(isSelected ? style.solid : style.outline)}
                            >
                              {style.label}
                            </Button>
                          );
                        })}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Monthly Attendance Report</CardTitle>
        </CardHeader>
        <CardContent>
          {loadingReport ? (
            <Loading plain />
          ) : report.length === 0 ? (
            <p className="text-sm text-muted-foreground">No attendance data yet this month.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Roll No</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Days Marked</TableHead>
                  <TableHead>Attendance %</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.map((entry) => (
                  <TableRow key={entry.studentId}>
                    <TableCell>{entry.rollNo}</TableCell>
                    <TableCell className="font-medium">{entry.name}</TableCell>
                    <TableCell>{entry.totalMarked}</TableCell>
                    <TableCell>{entry.percentage}%</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
