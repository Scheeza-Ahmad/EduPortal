import { AttendanceStatus } from '@prisma/client';
import { prisma } from './prisma';
import { addDays, pktDateKey, pktDayStart, pktWeekday } from './time';

const DEFAULT_WORKING_DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];

/** Whether the school is normally open today (Timetable Settings, working days). */
export async function isWorkingDay(schoolId: string): Promise<boolean> {
  const settings = await prisma.schoolSettings.findUnique({ where: { schoolId }, select: { workingDays: true } });
  const days = settings?.workingDays.length ? settings.workingDays : DEFAULT_WORKING_DAYS;
  return days.includes(pktWeekday());
}

export interface TodayAttendance {
  date: string;
  schoolDay: boolean;
  /** Students by the first mark they got today. */
  counts: Record<AttendanceStatus, number>;
  classes: number;
  /** Classes with students where nobody has marked attendance yet today. */
  notMarked: string[];
}

export async function getTodayAttendance(schoolId: string): Promise<TodayAttendance> {
  const today = pktDayStart();

  const [schoolDay, classes, records] = await Promise.all([
    isWorkingDay(schoolId),
    prisma.class.findMany({
      where: { schoolId, isActive: true, studentProfiles: { some: { user: { isActive: true } } } },
      select: { id: true, number: true, section: true },
      orderBy: [{ number: 'asc' }, { section: 'asc' }],
    }),
    prisma.attendance.findMany({
      where: { subject: { class: { schoolId } }, date: { gte: today, lt: addDays(today, 1) }, student: { isActive: true } },
      select: { studentId: true, status: true, subject: { select: { classId: true } } },
      orderBy: { createdAt: 'asc' },
    }),
  ]);

  const counts: Record<AttendanceStatus, number> = { present: 0, late: 0, half_day: 0, absent: 0, leave: 0 };
  const seen = new Set<string>();
  const markedClasses = new Set<string>();
  for (const record of records) {
    // An approved leave writes its own marks; that isn't the teacher taking attendance.
    if (record.status !== 'leave') markedClasses.add(record.subject.classId);
    if (seen.has(record.studentId)) continue;
    seen.add(record.studentId);
    counts[record.status] += 1;
  }

  return {
    date: pktDateKey(),
    schoolDay,
    counts,
    classes: classes.length,
    notMarked: classes.filter((c) => !markedClasses.has(c.id)).map((c) => `${c.number}-${c.section}`),
  };
}
