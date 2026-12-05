import { prisma } from './prisma';
import { addDays, dateOnly, pktDateKey } from './time';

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

    // Each PKT calendar day of the leave, in the date-only storage form
    // (UTC midnight) that markAttendance also uses, so a teacher's later
    // mark for the same day updates this row instead of adding a second one.
    const dates: Date[] = [];
    const end = dateOnly(pktDateKey(leaveRequest.endDate));
    for (let d = dateOnly(pktDateKey(leaveRequest.startDate)); d <= end; d = addDays(d, 1)) {
      dates.push(d);
    }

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
