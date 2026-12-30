import { prisma } from './prisma';
import { dayRangeLabel } from './time';

/** Tells the class about a newly published activity. Best-effort: the
 * activity is already saved, so a failure here must not fail the request. */
export async function notifyActivityPublished(activity: {
  id: string;
  subjectId: string;
  type: string;
  title: string;
  dueDate: Date;
}): Promise<void> {
  try {
    const subject = await prisma.subject.findUnique({
      where: { id: activity.subjectId },
      select: { name: true, classId: true },
    });
    if (!subject) return;

    const students = await prisma.studentProfile.findMany({
      where: { classId: subject.classId, user: { isActive: true } },
      select: { userId: true },
    });
    if (students.length === 0) return;

    await prisma.notification.createMany({
      data: students.map((s) => ({
        userId: s.userId,
        type: 'ACTIVITY_PUBLISHED',
        message: `New ${activity.type} in ${subject.name}: "${activity.title}" — due ${dayRangeLabel(activity.dueDate, activity.dueDate)}.`,
      })),
    });
  } catch (err) {
    console.error('[notifyActivityPublished] Failed to notify students', { activityId: activity.id, err });
  }
}
