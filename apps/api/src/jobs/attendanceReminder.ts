import { schedulePkt } from './schedule';
import { prisma } from '../utils/prisma';
import { sendEmail } from '../utils/mailer';
import { emailLayout, emailList, escapeHtml } from '../utils/emailTemplate';
import { addDays, pktDateKey, pktDayStart, pktWeekday } from '../utils/time';

const DEFAULT_WORKING_DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];

/**
 * Replaces the old "auto-attendance" job, which marked every student
 * PRESENT at 23:59 whenever a class teacher hadn't marked attendance —
 * including weekends, holidays and deactivated students. That hid real
 * absences and inflated every attendance figure.
 *
 * Now nothing is ever marked automatically. On a school day (one of the
 * school's working days and not a calendar holiday), at 15:00 PKT, each
 * class teacher whose class has no attendance for today gets a reminder,
 * and the school admin gets one summary of all such classes.
 */
export async function runAttendanceReminder(now: Date = new Date()): Promise<{ classesReminded: number }> {
  const dayStart = pktDayStart(now);
  const dayEnd = addDays(dayStart, 1);
  const weekday = pktWeekday(now);
  const dateLabel = pktDateKey(now);
  let classesReminded = 0;

  const schools = await prisma.school.findMany({
    where: { isActive: true, featureAttendance: true },
    select: { id: true, name: true, adminId: true, settings: { select: { workingDays: true } } },
  });

  for (const school of schools) {
    const workingDays = school.settings?.workingDays?.length ? school.settings.workingDays : DEFAULT_WORKING_DAYS;
    if (!workingDays.includes(weekday)) continue;

    const holiday = await prisma.academicDate.findFirst({
      where: { schoolId: school.id, type: 'holiday', date: { gte: dayStart, lt: dayEnd } },
      select: { id: true },
    });
    if (holiday) continue;

    const classes = await prisma.class.findMany({
      where: {
        schoolId: school.id,
        isActive: true,
        classTeacherId: { not: null },
        subjects: { some: { isActive: true } },
        studentProfiles: { some: { user: { isActive: true } } },
        // No attendance row for any of its subjects today.
        NOT: { subjects: { some: { attendance: { some: { date: { gte: dayStart, lt: dayEnd } } } } } },
      },
      select: {
        number: true,
        section: true,
        classTeacher: { select: { id: true, name: true, email: true, isActive: true } },
      },
      orderBy: [{ number: 'asc' }, { section: 'asc' }],
    });

    const unmarked: string[] = [];
    for (const cls of classes) {
      const teacher = cls.classTeacher;
      if (!teacher?.isActive) continue;
      const label = `Class ${cls.number}-${cls.section}`;
      unmarked.push(`${label} (${teacher.name})`);
      classesReminded += 1;

      await prisma.notification.create({
        data: {
          userId: teacher.id,
          type: 'ATTENDANCE_NOT_MARKED',
          message: `Attendance for ${label} hasn't been marked today (${dateLabel}). Please mark it.`,
        },
      });
      try {
        await sendEmail({
          to: teacher.email,
          subject: `Reminder: mark attendance for ${label}`,
          html: emailLayout({
            title: 'Attendance not marked yet',
            bodyHtml: `<p>Hi ${escapeHtml(teacher.name)},</p><p>Attendance for <strong>${escapeHtml(label)}</strong> hasn't been marked today (${dateLabel}). Please mark it in EduPortal.</p><p>Nothing has been marked automatically.</p>`,
          }),
        });
      } catch (err) {
        console.warn('[attendanceReminder] Teacher email failed', { teacherId: teacher.id, err });
      }
    }

    if (unmarked.length === 0 || !school.adminId) continue;
    const admin = await prisma.user.findFirst({
      where: { id: school.adminId, isActive: true },
      select: { id: true, email: true },
    });
    if (!admin) continue;

    await prisma.notification.create({
      data: {
        userId: admin.id,
        type: 'ATTENDANCE_NOT_MARKED',
        message: `${unmarked.length} class(es) have no attendance today (${dateLabel}): ${unmarked.join(', ')}`,
      },
    });
    try {
      await sendEmail({
        to: admin.email,
        subject: `${unmarked.length} class(es) have no attendance today`,
        html: emailLayout({
          title: `Attendance not marked — ${dateLabel}`,
          bodyHtml: `<p>These classes at ${escapeHtml(school.name)} have no attendance for today. The class teachers have been reminded.</p>${emailList(unmarked)}`,
        }),
      });
    } catch (err) {
      console.warn('[attendanceReminder] Admin email failed', { schoolId: school.id, err });
    }
  }

  return { classesReminded };
}

export function startAttendanceReminder(): void {
  // 15:00 PKT every day; non-working days and holidays are skipped inside.
  schedulePkt('0 15 * * *', async () => {
    try {
      const { classesReminded } = await runAttendanceReminder();
      if (classesReminded > 0) {
        console.log(`[attendanceReminder] Reminded ${classesReminded} class teacher(s).`);
      }
    } catch (err) {
      console.error('attendanceReminder job failed:', err);
    }
  });
}
