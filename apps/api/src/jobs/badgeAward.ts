import { prisma } from '../utils/prisma';
import { pktWeekStart } from '../utils/time';

function startOfWeek(): Date {
  return pktWeekStart(); // Monday 00:00 PKT
}

type StreakBadgeType = 'perfect_week' | 'top_of_class' | 'streak_7' | 'streak_30' | 'full_marks';

async function awardIfNotAlready(
  studentProfileId: string,
  type: StreakBadgeType,
  notAfter: Date
): Promise<void> {
  const existing = await prisma.badge.findFirst({
    where: { studentId: studentProfileId, type },
    orderBy: { awardedAt: 'desc' },
  });
  if (existing && existing.awardedAt >= notAfter) return; // already awarded for this streak/week

  await prisma.badge.create({ data: { studentId: studentProfileId, type } });
}

/** perfect_week — 100% attendance so far this week (must have at least one record). */
export async function checkPerfectWeek(studentUserId: string, studentProfileId: string): Promise<void> {
  const weekStart = startOfWeek();

  const records = await prisma.attendance.findMany({
    where: { studentId: studentUserId, date: { gte: weekStart } },
  });
  if (records.length === 0) return;

  const allPresent = records.every((r) => r.status === 'present');
  if (!allPresent) return;

  await awardIfNotAlready(studentProfileId, 'perfect_week', weekStart);
}

/** These badges are earned once per activity. Badge has no activity column, so
 * the number of badges is compared with the number earned: grading the same
 * work again can't add a second one. */
async function awardUpTo(studentProfileId: string, type: 'top_of_class' | 'full_marks', earned: number): Promise<void> {
  const awarded = await prisma.badge.count({ where: { studentId: studentProfileId, type } });
  if (awarded < earned) await prisma.badge.create({ data: { studentId: studentProfileId, type } });
}

/** Students with the highest marks, once everything handed in is graded.
 * With a single submission there is no one to be ahead of. */
function topStudents(submissions: { studentId: string; grade: { marks: number } | null }[]): string[] {
  if (submissions.length < 2) return [];
  const marks = submissions.map((s) => s.grade?.marks);
  if (marks.includes(undefined)) return [];
  const best = Math.max(...(marks as number[]));
  return best > 0 ? submissions.filter((s) => s.grade?.marks === best).map((s) => s.studentId) : [];
}

const submissionMarks = { select: { studentId: true, grade: { select: { marks: true } } } } as const;

/** top_of_class — highest marks in an activity, checked after each grade. */
export async function checkTopOfClass(activityId: string): Promise<void> {
  const activity = await prisma.activity.findUnique({
    where: { id: activityId },
    select: { submissions: submissionMarks },
  });

  for (const studentId of topStudents(activity?.submissions ?? [])) {
    const activities = await prisma.activity.findMany({
      where: { isActive: true, submissions: { some: { studentId, grade: { isNot: null } } } },
      select: { submissions: submissionMarks },
    });
    const earned = activities.filter((a) => topStudents(a.submissions).includes(studentId)).length;
    await awardUpTo(studentId, 'top_of_class', earned);
  }
}

/** streak_7 — last 7 submissions were all on time. */
export async function checkStreak7(studentProfileId: string): Promise<void> {
  const lastSeven = await prisma.submission.findMany({
    where: { studentId: studentProfileId },
    orderBy: { submittedAt: 'desc' },
    take: 7,
  });
  if (lastSeven.length < 7 || !lastSeven.every((s) => !s.isLate)) return;

  const streakStart = lastSeven[lastSeven.length - 1].submittedAt;
  await awardIfNotAlready(studentProfileId, 'streak_7', streakStart);
}

/** streak_30 — last 30 submissions were all on time. */
export async function checkStreak30(studentProfileId: string): Promise<void> {
  const lastThirty = await prisma.submission.findMany({
    where: { studentId: studentProfileId },
    orderBy: { submittedAt: 'desc' },
    take: 30,
  });
  if (lastThirty.length < 30 || !lastThirty.every((s) => !s.isLate)) return;

  const streakStart = lastThirty[lastThirty.length - 1].submittedAt;
  await awardIfNotAlready(studentProfileId, 'streak_30', streakStart);
}

/** full_marks — scored 100% on a graded activity. */
export async function checkFullMarks(studentProfileId: string): Promise<void> {
  const grades = await prisma.grade.findMany({
    where: { studentId: studentProfileId, submission: { activity: { isActive: true, totalMarks: { gt: 0 } } } },
    select: { marks: true, submission: { select: { activity: { select: { totalMarks: true } } } } },
  });
  const earned = grades.filter((g) => g.marks >= g.submission.activity.totalMarks).length;
  await awardUpTo(studentProfileId, 'full_marks', earned);
}
