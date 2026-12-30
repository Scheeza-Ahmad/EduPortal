import { prisma } from './prisma';
import { addDays, dateOnly, pktDateKey } from './time';

/** Each PKT calendar day of the leave, in the date-only storage form (UTC
 * midnight) that markAttendance also uses, so a teacher's later mark for the
 * same day updates that row instead of adding a second one. */
function leaveDates(leave: { startDate: Date; endDate: Date }): Date[] {
  const dates: Date[] = [];
  const end = dateOnly(pktDateKey(leave.endDate));
  for (let d = dateOnly(pktDateKey(leave.startDate)); d <= end; d = addDays(d, 1)) dates.push(d);
  return dates;
}

/** An approved leave was turned down after all: the leave marks it created
 * are removed, so those days count as not marked again. Marks a teacher has
 * changed since (present, absent) stay. */
export async function removeLeaveAttendance(leave: {
  id: string;
  requesterId: string;
  startDate: Date;
  endDate: Date;
  type: string;
}): Promise<void> {
  try {
    await prisma.attendance.deleteMany({
      where: {
        studentId: leave.requesterId,
        date: { in: leaveDates(leave) },
        status: leave.type === 'half_day' ? 'half_day' : 'leave',
      },
    });
  } catch (err) {
    console.error('[removeLeaveAttendance] Failed to remove leave marks', { leaveRequestId: leave.id, err });
  }
}

/**
 * Approving a student leave request auto-creates matching Attendance rows
 * for every subject in their class across the requested date range — a
 * full leave or half-day, once granted, shouldn't also need a separate
 * manual attendance mark for those days. Shared by both the teacher and
 * admin leave-review endpoints.
 */
export async function applyLeaveAttendance(leaveRequest: {
  id: string;
  requesterId: string;
  startDate: Date;
  endDate: Date;
  type: string;
}): Promise<void> {
  try {
    const requesterProfile = await prisma.studentProfile.findUnique({
      where: { userId: leaveRequest.requesterId },
      select: { classId: true },
    });
    if (!requesterProfile) return;

    const subjectsInClass = await prisma.subject.findMany({
      where: { classId: requesterProfile.classId, isActive: true },
      select: { id: true },
    });

    const attendanceStatus = leaveRequest.type === 'half_day' ? 'half_day' : 'leave';

    const dates = leaveDates(leaveRequest);

    for (const subj of subjectsInClass) {
      for (const d of dates) {
        await prisma.attendance.upsert({
          where: {
            studentId_subjectId_date: { studentId: leaveRequest.requesterId, subjectId: subj.id, date: d },
          },
          create: { studentId: leaveRequest.requesterId, subjectId: subj.id, date: d, status: attendanceStatus },
          update: { status: attendanceStatus },
        });
      }
    }
  } catch (err) {
    console.error('[applyLeaveAttendance] Failed to auto-create attendance', { leaveRequestId: leaveRequest.id, err });
  }
}
