import { Response } from 'express';
import { ReportStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../utils/prisma';
import {
  addDays,
  dateString,
  dayRangeLabel,
  MONTH_ERROR,
  monthKey,
  parseDateOnly,
  pktDayOfWeek,
  pktDayStart,
  pktMonthKey,
  pktMonthRange,
  pktMonthStart,
  pktToday,
  monthLabel,
} from '../utils/time';
import { send } from '../utils/response';
import { auditLog } from '../utils/audit';
import { AuthRequest } from '../middleware/auth';
import { checkAbsenceStreak } from '../jobs/absenceStreak';
import { checkFullMarks, checkPerfectWeek, checkTopOfClass } from '../jobs/badgeAward';
import { applyLeaveAttendance, removeLeaveAttendance } from '../utils/leaveAttendance';
import { notifyActivityPublished } from '../utils/activityNotify';
import { didAttend } from '../utils/attendance';
import { byRollNo } from '../utils/rollNo';
import { notifyAnnouncementAudience, notifyAnnouncementRecipients } from '../utils/announcementNotify';
import { subtractMoney } from '../utils/money';
import { getLateRule, withCurrentFee } from '../utils/fees';
import { fileLink, fileLinkErrorOr } from '../utils/fileLink';

// ---------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------

/** Verifies a subject belongs to this teacher — every subject/attendance/
 * timetable-scoped route needs this so a teacher can never touch another
 * teacher's data. */
async function findOwnSubject(teacherId: string, subjectId: string) {
  return prisma.subject.findFirst({ where: { id: subjectId, teacherId } });
}

/** Verifies an activity was created by this teacher (and not deleted since). */
async function findOwnActivity(teacherId: string, activityId: string) {
  return prisma.activity.findFirst({ where: { id: activityId, createdById: teacherId, isActive: true } });
}

/** Class-teacher-only features (attendance, class fees, leave requests, half
 * day) are scoped to classes this teacher is the *assigned class teacher*
 * for — a narrower set than "classes I teach a subject in". */
async function isClassTeacherOfClass(teacherId: string, classId: string): Promise<boolean> {
  const cls = await prisma.class.findFirst({ where: { id: classId, classTeacherId: teacherId } });
  return Boolean(cls);
}

async function getMyClassTeacherClassIds(teacherId: string): Promise<string[]> {
  const classes = await prisma.class.findMany({
    where: { classTeacherId: teacherId },
    select: { id: true },
  });
  return classes.map((c) => c.id);
}

// =================================================================
// 1. Dashboard
// GET /api/teacher/dashboard
// =================================================================

export async function getDashboard(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;
  console.log('[teacher dashboard] starting...', { teacherId });

  const today = pktDayStart();
  const tomorrow = addDays(today, 1);
  const in7Days = addDays(today, 7);

  // Promise.allSettled (not Promise.all) so one failing section degrades to
  // an empty default instead of taking the whole dashboard down with it —
  // this endpoint never actually touched TeacherProfile, so that wasn't the
  // real risk here; a genuinely failing query in any one branch was.
  const [subjectsResult, ungradedResult, upcomingResult, auditResult, slotsResult] = await Promise.allSettled([
    prisma.subject.findMany({
      where: { teacherId, isActive: true },
      include: { class: { select: { id: true, number: true, section: true, wing: true } } },
    }),
    // Oldest work first: those students have waited longest.
    prisma.activity.findMany({
      where: { subject: { teacherId }, isActive: true, submissions: { some: { grade: null } } },
      orderBy: { dueDate: 'asc' },
      select: {
        id: true,
        title: true,
        subject: { select: { name: true, class: { select: { number: true, section: true } } } },
        _count: { select: { submissions: { where: { grade: null } } } },
      },
    }),
    prisma.activity.findMany({
      where: {
        subject: { teacherId },
        isDraft: false,
        isActive: true,
        dueDate: { gte: today, lte: in7Days },
      },
      orderBy: { dueDate: 'asc' },
      include: { subject: { select: { id: true, name: true } } },
    }),
    prisma.auditLog.findMany({
      where: { userId: teacherId },
      orderBy: { createdAt: 'desc' },
      take: 5,
    }),
    prisma.timetableSlot.findMany({
      where: { subject: { teacherId, isActive: true }, dayOfWeek: pktDayOfWeek() },
      orderBy: { startTime: 'asc' },
      select: { id: true, subjectId: true, startTime: true, endTime: true, room: true },
    }),
  ]);

  if (subjectsResult.status === 'rejected') console.error('[teacher dashboard] mySubjects failed', subjectsResult.reason);
  if (ungradedResult.status === 'rejected') console.error('[teacher dashboard] ungradedCount failed', ungradedResult.reason);
  if (upcomingResult.status === 'rejected') console.error('[teacher dashboard] upcomingActivities failed', upcomingResult.reason);
  if (auditResult.status === 'rejected') console.error('[teacher dashboard] recentAuditLogs failed', auditResult.reason);

  if (slotsResult.status === 'rejected') console.error('[teacher dashboard] todaySlots failed', slotsResult.reason);

  const mySubjects = subjectsResult.status === 'fulfilled' ? subjectsResult.value : [];
  const ungradedActivities = (ungradedResult.status === 'fulfilled' ? ungradedResult.value : []).map((a) => ({
    id: a.id,
    title: a.title,
    subjectName: a.subject.name,
    classLabel: `${a.subject.class.number}-${a.subject.class.section}`,
    count: a._count.submissions,
  }));
  const ungradedCount = ungradedActivities.reduce((sum, a) => sum + a.count, 0);
  const todaySlots = slotsResult.status === 'fulfilled' ? slotsResult.value : [];
  const upcomingActivities = upcomingResult.status === 'fulfilled' ? upcomingResult.value : [];
  const recentAuditLogs = auditResult.status === 'fulfilled' ? auditResult.value : [];

  let attendanceToday: { subjectId: string; subjectName: string; classLabel: string; marked: boolean }[] = [];
  try {
    attendanceToday = await Promise.all(
      mySubjects.map(async (subject) => {
        const marked = await prisma.attendance.findFirst({
          where: { subjectId: subject.id, date: { gte: today, lt: tomorrow } },
        });
        return {
          subjectId: subject.id,
          subjectName: subject.name,
          classLabel: `${subject.class.number}-${subject.class.section}`,
          marked: Boolean(marked),
        };
      })
    );
  } catch (err) {
    console.error('[teacher dashboard] attendanceToday failed', err);
  }

  console.log('[teacher dashboard] done', {
    subjects: mySubjects.length,
    ungradedCount,
    upcoming: upcomingActivities.length,
  });

  send(res, 200, {
    mySubjects,
    ungradedSubmissionsCount: ungradedCount,
    ungradedActivities: ungradedActivities.slice(0, 5),
    attendanceToday,
    todaySlots,
    upcomingDueDates: upcomingActivities,
    recentActivity: recentAuditLogs,
  });
}

// =================================================================
// 2. Activities
// =================================================================

export async function getActivities(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;

  const activities = await prisma.activity.findMany({
    where: { createdById: teacherId, isActive: true },
    include: { subject: { include: { class: true } } },
    orderBy: { createdAt: 'desc' },
  });

  send(res, 200, { activities });
}

// GET /api/teacher/activities/reuse — activities from past terms (due date
// already passed) that the teacher might want to duplicate for a new term.
export async function getReusableActivities(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;

  const activities = await prisma.activity.findMany({
    where: { createdById: teacherId, isActive: true, dueDate: { lt: new Date() } },
    include: { subject: { select: { id: true, name: true } } },
    orderBy: { dueDate: 'desc' },
    take: 50,
  });

  send(res, 200, { activities });
}

export async function getActivity(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;
  const { id } = req.params;

  const activity = await prisma.activity.findFirst({
    where: { id, createdById: teacherId, isActive: true },
    include: {
      subject: { include: { class: true } },
      submissions: { include: { grade: true } },
    },
  });

  if (!activity) {
    send(res, 404, undefined, 'Activity not found');
    return;
  }

  send(res, 200, activity);
}

const MAX_TOTAL_MARKS = 1000;

const createActivitySchema = z.object({
  subjectId: z.string().min(1),
  type: z.enum(['assignment', 'quiz', 'project', 'presentation']),
  title: z.string().min(1),
  description: z.string().optional(),
  dueDate: dateString,
  totalMarks: z.number().int().positive().max(MAX_TOTAL_MARKS),
  fileUrl: fileLink.optional(),
  isDraft: z.boolean().optional(),
});

export async function createActivity(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;

  const parsed = createActivitySchema.safeParse(req.body);
  if (!parsed.success) {
    send(res, 400, undefined, fileLinkErrorOr(parsed.error, 'Invalid activity data'));
    return;
  }
  const { subjectId, type, title, description, dueDate, totalMarks, fileUrl, isDraft } =
    parsed.data;

  const subject = await findOwnSubject(teacherId, subjectId);
  if (!subject) {
    send(res, 400, undefined, 'Subject not found or not assigned to you');
    return;
  }

  const activity = await prisma.activity.create({
    data: {
      subjectId,
      createdById: teacherId,
      type,
      title,
      description,
      dueDate: new Date(dueDate),
      totalMarks,
      fileUrl,
      isDraft: isDraft ?? false,
      // A due date already in the past means submissions are closed.
      isLocked: new Date(dueDate) <= new Date(),
    },
  });

  await auditLog({
    userId: teacherId,
    action: 'ACTIVITY_CREATE',
    targetTable: 'Activity',
    targetId: activity.id,
    meta: { subjectId, title, type },
    ip: req.ip,
  });

  if (!activity.isDraft) await notifyActivityPublished(activity);

  send(res, 201, activity);
}

const updateActivitySchema = z.object({
  title: z.string().min(1).optional(),
  description: z.string().optional(),
  dueDate: dateString.optional(),
  totalMarks: z.number().int().positive().max(MAX_TOTAL_MARKS).optional(),
  fileUrl: fileLink.optional(),
  isDraft: z.boolean().optional(),
});

export async function updateActivity(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;
  const { id } = req.params;

  const existing = await findOwnActivity(teacherId, id);
  if (!existing) {
    send(res, 404, undefined, 'Activity not found');
    return;
  }

  const parsed = updateActivitySchema.safeParse(req.body);
  if (!parsed.success) {
    send(res, 400, undefined, fileLinkErrorOr(parsed.error, 'Invalid activity data'));
    return;
  }
  const { title, description, dueDate, totalMarks, fileUrl, isDraft } = parsed.data;

  // Lowering total marks below a grade already given would leave a student
  // with e.g. 18/15.
  if (totalMarks !== undefined) {
    const highest = await prisma.grade.aggregate({
      where: { submission: { activityId: id } },
      _max: { marks: true },
    });
    const maxGiven = highest._max.marks;
    if (maxGiven !== null && maxGiven > totalMarks) {
      send(res, 400, undefined, `Total marks can't be lower than a grade already given (${maxGiven}).`);
      return;
    }
  }

  const newDueDate = dueDate ? new Date(dueDate) : undefined;

  const updated = await prisma.activity.update({
    where: { id },
    data: {
      title,
      description,
      dueDate: newDueDate,
      totalMarks,
      fileUrl,
      isDraft,
      // Moving the deadline re-opens (future) or closes (past) submissions;
      // previously an extended deadline stayed locked.
      ...(newDueDate ? { isLocked: newDueDate <= new Date() } : {}),
    },
  });

  await auditLog({
    userId: teacherId,
    action: 'ACTIVITY_UPDATE',
    targetTable: 'Activity',
    targetId: id,
    meta: parsed.data,
    ip: req.ip,
  });

  if (existing.isDraft && !updated.isDraft) await notifyActivityPublished(updated);

  send(res, 200, updated);
}

export async function deleteActivity(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;
  const { id } = req.params;

  const existing = await findOwnActivity(teacherId, id);
  if (!existing) {
    send(res, 404, undefined, 'Activity not found');
    return;
  }

  await prisma.activity.update({ where: { id }, data: { isActive: false } });

  await auditLog({
    userId: teacherId,
    action: 'ACTIVITY_DELETE',
    targetTable: 'Activity',
    targetId: id,
    ip: req.ip,
  });

  send(res, 200, { message: 'Activity deleted' });
}

export async function publishActivity(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;
  const { id } = req.params;

  const existing = await findOwnActivity(teacherId, id);
  if (!existing) {
    send(res, 404, undefined, 'Activity not found');
    return;
  }

  const updated = await prisma.activity.update({
    where: { id },
    // A draft published after its due date opens already closed.
    data: { isDraft: false, isLocked: existing.dueDate <= new Date() },
  });

  await auditLog({
    userId: teacherId,
    action: 'ACTIVITY_PUBLISH',
    targetTable: 'Activity',
    targetId: id,
    ip: req.ip,
  });

  if (existing.isDraft) await notifyActivityPublished(updated);

  send(res, 200, updated);
}

// =================================================================
// 3. Submissions
// =================================================================

export async function getSubmissions(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;
  const { activityId } = req.params;

  const activity = await findOwnActivity(teacherId, activityId);
  if (!activity) {
    send(res, 404, undefined, 'Activity not found');
    return;
  }

  const submissions = await prisma.submission.findMany({
    where: { activityId },
    include: {
      studentUser: { select: { id: true, name: true, email: true } },
      grade: true,
    },
    orderBy: { submittedAt: 'asc' },
  });

  send(res, 200, { submissions });
}

const gradeSubmissionSchema = z.object({
  marks: z.number().nonnegative(),
  feedback: z.string().optional(),
});

export async function gradeSubmission(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;
  const { id } = req.params;

  const parsed = gradeSubmissionSchema.safeParse(req.body);
  if (!parsed.success) {
    send(res, 400, undefined, 'Invalid grade data');
    return;
  }
  const { marks, feedback } = parsed.data;

  const submission = await prisma.submission.findFirst({
    where: { id, activity: { createdById: teacherId, isActive: true } },
    include: { activity: { include: { subject: { select: { name: true } } } }, grade: true },
  });
  if (!submission) {
    send(res, 404, undefined, 'Submission not found');
    return;
  }

  if (marks > submission.activity.totalMarks) {
    send(res, 400, undefined, `Marks cannot exceed ${submission.activity.totalMarks}`);
    return;
  }

  const grade = await prisma.grade.upsert({
    where: { submissionId: id },
    create: { submissionId: id, studentId: submission.studentId, marks, feedback },
    update: { marks, feedback },
  });

  await auditLog({
    userId: teacherId,
    action: 'SUBMISSION_GRADE',
    targetTable: 'Grade',
    targetId: grade.id,
    meta: { submissionId: id, marks },
    ip: req.ip,
  });

  // Non-fatal: the grade itself is saved.
  const before = submission.grade;
  const changed = !before || before.marks !== marks || (before.feedback ?? '') !== (feedback ?? before.feedback ?? '');
  try {
    if (changed) {
      const { title, totalMarks, subject } = submission.activity;
      await prisma.notification.create({
        data: {
          userId: submission.studentUserId,
          type: 'GRADED',
          message: `${before ? 'Your grade was updated' : 'You got a grade'}: ${marks} / ${totalMarks} in "${title}" (${subject.name}).`,
        },
      });
    }
    await checkTopOfClass(submission.activityId);
    await checkFullMarks(submission.studentId);
  } catch (err) {
    console.warn('[gradeSubmission] Post-grade steps failed:', err);
  }

  send(res, 200, grade);
}

// =================================================================
// 4. Attendance
// =================================================================

export async function getAttendanceForDate(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;
  const { subjectId, date } = req.params;

  const subject = await findOwnSubject(teacherId, subjectId);
  if (!subject) {
    send(res, 404, undefined, 'Subject not found');
    return;
  }

  const day = parseDateOnly(date);
  if (!day) {
    send(res, 400, undefined, 'Invalid date');
    return;
  }
  const dayStart = pktDayStart(day);
  const dayEnd = addDays(dayStart, 1);

  const [students, records] = await Promise.all([
    prisma.studentProfile.findMany({
      // Deactivated students no longer appear on the register.
      where: { classId: subject.classId, user: { isActive: true } },
      include: { user: { select: { id: true, name: true } } },
    }),
    prisma.attendance.findMany({
      where: { subjectId, date: { gte: dayStart, lt: dayEnd } },
    }),
  ]);

  const statusByStudentId = new Map(records.map((r) => [r.studentId, r.status]));

  const roster = students.sort(byRollNo).map((s) => ({
    studentId: s.user.id,
    name: s.user.name,
    rollNo: s.rollNo,
    status: statusByStudentId.get(s.user.id) ?? null,
  }));

  send(res, 200, { roster });
}

const markAttendanceSchema = z.object({
  subjectId: z.string().min(1),
  date: dateString,
  records: z.array(
    z.object({
      studentId: z.string().min(1),
      status: z.enum(['present', 'absent', 'late', 'leave', 'half_day']),
    })
  ),
});

export async function markAttendance(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;

  const parsed = markAttendanceSchema.safeParse(req.body);
  if (!parsed.success) {
    send(res, 400, undefined, 'Invalid attendance data');
    return;
  }
  const { subjectId, date, records } = parsed.data;

  const subject = await findOwnSubject(teacherId, subjectId);
  if (!subject) {
    send(res, 400, undefined, 'Subject not found or not assigned to you');
    return;
  }

  if (!(await isClassTeacherOfClass(teacherId, subject.classId))) {
    send(res, 403, undefined, 'Only the class teacher can mark attendance for this class.');
    return;
  }

  // The PKT calendar day, stored as UTC midnight (see utils/time.ts) — the
  // same day whether the server runs on UTC or on a PKT laptop.
  const attendanceDate = parseDateOnly(date);
  if (!attendanceDate) {
    send(res, 400, undefined, 'Invalid date');
    return;
  }
  if (attendanceDate > pktToday()) {
    send(res, 400, undefined, 'Attendance cannot be marked for a future date.');
    return;
  }

  // Only active students of this subject's class can be marked — otherwise a
  // teacher could write attendance rows for any student ID in the system.
  const studentIds = [...new Set(records.map((r) => r.studentId))];
  const validStudents = await prisma.studentProfile.count({
    where: { classId: subject.classId, userId: { in: studentIds }, user: { isActive: true } },
  });
  if (validStudents !== studentIds.length) {
    send(res, 400, undefined, 'Some students are not in this class.');
    return;
  }

  await Promise.all(
    records.map((r) =>
      prisma.attendance.upsert({
        where: {
          studentId_subjectId_date: { studentId: r.studentId, subjectId, date: attendanceDate },
        },
        create: { studentId: r.studentId, subjectId, date: attendanceDate, status: r.status },
        update: { status: r.status },
      })
    )
  );

  await auditLog({
    userId: teacherId,
    action: 'ATTENDANCE_MARK',
    targetTable: 'Attendance',
    meta: { subjectId, date, count: records.length },
    ip: req.ip,
  });

  // Sync check: 3-day absence streak -> email teacher.
  const absentStudentIds = records.filter((r) => r.status === 'absent').map((r) => r.studentId);
  await Promise.all(absentStudentIds.map((studentId) => checkAbsenceStreak(studentId, subjectId, teacherId)));

  // Perfect-week badge check for everyone just marked (idempotent — see
  // awardIfNotAlready — so re-marking the same day is harmless).
  try {
    const studentUserIds = records.map((r) => r.studentId);
    const profiles = await prisma.studentProfile.findMany({
      where: { userId: { in: studentUserIds } },
      select: { id: true, userId: true },
    });
    await Promise.all(profiles.map((p) => checkPerfectWeek(p.userId, p.id)));
  } catch (err) {
    console.warn('[markAttendance] perfect_week check failed:', err);
  }

  send(res, 200, { message: 'Attendance marked' });
}

export async function getAttendanceReport(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;
  const { subjectId } = req.params;

  const subject = await findOwnSubject(teacherId, subjectId);
  if (!subject) {
    send(res, 404, undefined, 'Subject not found');
    return;
  }

  const startOfMonth = pktMonthStart();

  const [students, records] = await Promise.all([
    prisma.studentProfile.findMany({
      where: { classId: subject.classId, user: { isActive: true } },
      include: { user: { select: { id: true, name: true } } },
    }),
    prisma.attendance.findMany({
      where: { subjectId, date: { gte: startOfMonth } },
    }),
  ]);

  const report = students.sort(byRollNo).map((s) => {
    const studentRecords = records.filter((r) => r.studentId === s.user.id);
    const presentCount = studentRecords.filter((r) => didAttend(r.status)).length;
    const total = studentRecords.length;
    return {
      studentId: s.user.id,
      name: s.user.name,
      rollNo: s.rollNo,
      totalMarked: total,
      percentage: total > 0 ? Math.round((presentCount / total) * 1000) / 10 : 0,
    };
  });

  send(res, 200, { report });
}

// =================================================================
// 5. My Classes & Subjects
// =================================================================

export async function getMySubjects(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;

  const subjects = await prisma.subject.findMany({
    where: { teacherId, isActive: true },
    include: { class: true },
    orderBy: { name: 'asc' },
  });

  send(res, 200, { subjects });
}

export async function getMyClasses(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;

  // "Classes I teach in" = classes where I have a subject, plus any class
  // I'm the assigned class teacher for.
  const [subjectClasses, classTeacherClasses] = await Promise.all([
    prisma.class.findMany({ where: { subjects: { some: { teacherId } } } }),
    prisma.class.findMany({ where: { classTeacherId: teacherId } }),
  ]);

  const byId = new Map([...subjectClasses, ...classTeacherClasses].map((c) => [c.id, c]));

  send(res, 200, { classes: Array.from(byId.values()) });
}

// GET /api/teacher/classes/:classId — roster + this teacher's subjects for
// one of "my classes" (same scope rule as getMyClasses: I teach a subject
// there, or I'm the assigned class teacher).
export async function getClassDetail(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;
  const { classId } = req.params;

  const classItem = await prisma.class.findFirst({
    where: {
      id: classId,
      OR: [{ subjects: { some: { teacherId } } }, { classTeacherId: teacherId }],
    },
  });
  if (!classItem) {
    send(res, 404, undefined, 'Class not found or you are not assigned to it');
    return;
  }

  const [mySubjectsHere, students] = await Promise.all([
    prisma.subject.findMany({
      where: { classId, teacherId, isActive: true },
      orderBy: { name: 'asc' },
    }),
    prisma.studentProfile.findMany({
      where: { classId, user: { isActive: true } },
      include: { user: { select: { id: true, name: true, email: true } } },
    }),
  ]);

  send(res, 200, {
    class: classItem,
    isClassTeacher: classItem.classTeacherId === teacherId,
    mySubjectsHere,
    students: students.sort(byRollNo).map((s) => ({
      id: s.userId,
      name: s.user.name,
      email: s.user.email,
      rollNo: s.rollNo,
    })),
  });
}

// GET /api/teacher/timetable — every slot across every class where this
// teacher is the assigned subject teacher, ordered for a weekly grid.
export async function getTeacherTimetable(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;

  const slots = await prisma.timetableSlot.findMany({
    where: { subject: { teacherId, isActive: true }, class: { isActive: true } },
    include: { subject: { select: { id: true, name: true } }, class: { select: { id: true, number: true, section: true } } },
    orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
  });

  send(res, 200, { slots });
}

// =================================================================
// 6. Announcements
// =================================================================

export async function getMyClassAnnouncements(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;

  const myClasses = await prisma.class.findMany({
    where: { OR: [{ subjects: { some: { teacherId } } }, { classTeacherId: teacherId }] },
    select: { id: true },
  });
  const classIds = myClasses.map((c) => c.id);

  const announcements = await prisma.announcement.findMany({
    where: { classId: { in: classIds }, isActive: true },
    include: { author: { select: { id: true, name: true } }, class: true },
    orderBy: { createdAt: 'desc' },
  });

  send(res, 200, { announcements });
}

const createTeacherAnnouncementSchema = z.object({
  title: z.string().min(1),
  body: z.string().min(1),
  classId: z.string().min(1),
  audience: z.enum(['my_class', 'my_subject_students', 'wing_teachers', 'all_teachers', 'school_wide']).optional(),
  subjectId: z.string().optional(),
});

export async function createTeacherAnnouncement(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;

  const parsed = createTeacherAnnouncementSchema.safeParse(req.body);
  if (!parsed.success) {
    send(res, 400, undefined, 'Invalid announcement data');
    return;
  }
  const { title, body, classId, audience, subjectId } = parsed.data;

  const targetClass = await prisma.class.findFirst({
    where: {
      id: classId,
      OR: [{ subjects: { some: { teacherId } } }, { classTeacherId: teacherId }],
    },
  });
  if (!targetClass) {
    send(res, 400, undefined, 'You are not assigned to this class');
    return;
  }

  const announcement = await prisma.announcement.create({
    data: {
      title,
      body,
      classId,
      schoolId: targetClass.schoolId,
      authorId: teacherId,
    },
  });

  await auditLog({
    userId: teacherId,
    action: 'ANNOUNCEMENT_CREATE',
    targetTable: 'Announcement',
    targetId: announcement.id,
    meta: { title, classId, audience },
    ip: req.ip,
  });

  if (audience && audience !== 'my_class') {
    const teacherProfile = await prisma.teacherProfile.findUnique({ where: { userId: teacherId } });
    await notifyAnnouncementAudience({
      schoolId: targetClass.schoolId,
      authorId: teacherId,
      title,
      body,
      audience,
      classId,
      subjectId,
      wing: (teacherProfile?.wing as 'junior' | 'senior' | null) ?? null,
    });
  } else {
    await notifyAnnouncementRecipients({
      schoolId: targetClass.schoolId,
      authorId: teacherId,
      title,
      body,
      classId,
    });
  }

  send(res, 201, announcement);
}

export async function deleteTeacherAnnouncement(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;
  const { id } = req.params;

  const existing = await prisma.announcement.findFirst({ where: { id, authorId: teacherId } });
  if (!existing) {
    send(res, 404, undefined, 'Announcement not found');
    return;
  }

  await prisma.announcement.update({ where: { id }, data: { isActive: false } });

  await auditLog({
    userId: teacherId,
    action: 'ANNOUNCEMENT_DELETE',
    targetTable: 'Announcement',
    targetId: id,
    ip: req.ip,
  });

  send(res, 200, { message: 'Announcement deleted' });
}

// =================================================================
// Fee Defaulters
// GET /api/teacher/fee-defaulters
// =================================================================

export async function getFeeDefaulters(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;

  const monthYear = pktMonthKey();

  // "My classes" = classes I have a subject in, plus any class I'm the
  // assigned class teacher for — same definition getMyClasses uses.
  const myClasses = await prisma.class.findMany({
    where: { OR: [{ subjects: { some: { teacherId } } }, { classTeacherId: teacherId } ] },
    select: { id: true },
  });
  const classIds = myClasses.map((c) => c.id);
  if (classIds.length === 0) {
    send(res, 200, { monthYear, defaulters: [] });
    return;
  }

  const rows = await prisma.studentFee.findMany({
    where: {
      status: { not: 'paid' },
      feeStructure: { monthYear },
      student: { studentProfile: { classId: { in: classIds } } },
    },
    include: {
      student: {
        select: {
          name: true,
          studentProfile: { select: { class: { select: { number: true, section: true } } } },
        },
      },
    },
  });
  const rule = await getLateRule(req.user!.schoolId);
  const fees = rows.map((f) => withCurrentFee(f, rule)).sort((a, b) => b.totalDue - a.totalDue);

  send(res, 200, {
    monthYear,
    defaulters: fees.map((f) => ({
      studentName: f.student.name,
      className: f.student.studentProfile?.class.number ?? null,
      section: f.student.studentProfile?.class.section ?? null,
      totalDue: subtractMoney(f.totalDue, f.paidAmount),
      status: f.status,
    })),
  });
}

// =================================================================
// Class Fees — full fee/challan view for students in the teacher's classes
// GET /api/teacher/class-fees?monthYear=2026-09
// =================================================================

export async function getClassFees(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;
  const monthYear = req.query.monthYear ? String(req.query.monthYear) : pktMonthKey();
  if (!monthKey.safeParse(monthYear).success) {
    send(res, 400, undefined, MONTH_ERROR);
    return;
  }

  // Class fees are class-teacher-only — a subject teacher has no reason to
  // see the fee/challan status of students they only teach one subject to.
  const classIds = await getMyClassTeacherClassIds(teacherId);
  if (classIds.length === 0) {
    send(res, 200, { monthYear, fees: [] });
    return;
  }

  const rows = await prisma.studentFee.findMany({
    where: { feeStructure: { monthYear }, student: { studentProfile: { classId: { in: classIds } } } },
    include: {
      student: {
        select: {
          name: true,
          studentProfile: {
            select: { id: true, rollNo: true, class: { select: { number: true, section: true } } },
          },
        },
      },
      feeStructure: { select: { dueDate: true } },
    },
  });
  const rule = await getLateRule(req.user!.schoolId);
  const fees = rows.map((f) => withCurrentFee(f, rule)).sort((a, b) => b.totalDue - a.totalDue);

  send(res, 200, {
    monthYear,
    fees: fees.map((f) => ({
      id: f.id,
      studentProfileId: f.student.studentProfile?.id ?? null,
      studentName: f.student.name,
      rollNo: f.student.studentProfile?.rollNo ?? '—',
      classNumber: f.student.studentProfile?.class.number ?? null,
      section: f.student.studentProfile?.class.section ?? null,
      dueDate: f.feeStructure.dueDate,
      baseFee: f.baseFee,
      discountAmount: f.discountAmount,
      netPayable: f.netPayable,
      lateFine: f.lateFine,
      totalDue: f.totalDue,
      paidAmount: f.paidAmount,
      status: f.status,
    })),
  });
}

// =================================================================
// Monthly Report
// =================================================================

async function computeReportStats(
  teacherId: string,
  monthYear: string
): Promise<{ activitiesCount: number; attendanceRate: number; studentsInClasses: number }> {
  const { start, end } = pktMonthRange(monthYear);

  const [activitiesCount, attendanceRecords, classes] = await Promise.all([
    prisma.activity.count({
      where: { subject: { teacherId }, createdAt: { gte: start, lt: end } },
    }),
    prisma.attendance.findMany({
      where: { subject: { teacherId }, date: { gte: start, lt: end } },
      select: { status: true },
    }),
    prisma.class.findMany({
      where: { OR: [{ subjects: { some: { teacherId } } }, { classTeacherId: teacherId }] },
      select: { id: true },
    }),
  ]);

  const attendanceRate =
    attendanceRecords.length > 0
      ? (attendanceRecords.filter((a) => didAttend(a.status)).length / attendanceRecords.length) * 100
      : 0;

  const studentsInClasses =
    classes.length > 0
      ? await prisma.studentProfile.count({ where: { classId: { in: classes.map((c) => c.id) } } })
      : 0;

  return { activitiesCount, attendanceRate: Math.round(attendanceRate), studentsInClasses };
}

/** Finds the coordinator(s) covering a teacher's wing, for notifications. */
async function findWingCoordinators(schoolId: string, teacherWing: string) {
  return prisma.user.findMany({
    where: {
      schoolId,
      role: 'coordinator',
      teacherProfile: {
        coordinatorWing: teacherWing === 'both' ? undefined : (teacherWing as 'junior' | 'senior'),
      },
    },
  });
}

// GET /api/teacher/monthly-report/:monthYear
export async function getMonthlyReport(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;
  const { monthYear } = req.params;
  if (!monthKey.safeParse(monthYear).success) {
    send(res, 400, undefined, MONTH_ERROR);
    return;
  }

  const [report, stats] = await Promise.all([
    prisma.monthlyReport.findUnique({ where: { teacherId_monthYear: { teacherId, monthYear } } }),
    computeReportStats(teacherId, monthYear),
  ]);

  send(res, 200, { report, stats });
}

const EDITABLE_REPORT_STATUSES: ReportStatus[] = ['draft', 'rejected'];

const upsertReportSchema = z.object({
  monthYear: monthKey,
  studentPerformanceSummary: z.string().max(2000).optional(),
  challengesFaced: z.string().max(2000).optional(),
  plansNextMonth: z.string().max(2000).optional(),
});

// POST /api/teacher/monthly-report
export async function upsertMonthlyReport(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;
  const schoolId = req.user!.schoolId;
  if (!schoolId) {
    send(res, 403, undefined, 'No school assigned to this account');
    return;
  }

  const parsed = upsertReportSchema.safeParse(req.body);
  if (!parsed.success) {
    const badMonth = parsed.error.issues.some((i) => i.path[0] === 'monthYear');
    send(res, 400, undefined, badMonth ? MONTH_ERROR : 'Invalid monthly report data');
    return;
  }
  const { monthYear, studentPerformanceSummary, challengesFaced, plansNextMonth } = parsed.data;

  // Once it is with the coordinator it can't be changed, unless they send it back.
  const existing = await prisma.monthlyReport.findUnique({ where: { teacherId_monthYear: { teacherId, monthYear } } });
  if (existing && !EDITABLE_REPORT_STATUSES.includes(existing.status)) {
    send(res, 409, undefined, `This report is already ${existing.status}, so it can't be changed.`);
    return;
  }

  const stats = await computeReportStats(teacherId, monthYear);

  const report = await prisma.monthlyReport.upsert({
    where: { teacherId_monthYear: { teacherId, monthYear } },
    update: {
      activitiesCount: stats.activitiesCount,
      attendanceRate: stats.attendanceRate,
      studentPerformanceSummary,
      challengesFaced,
      plansNextMonth,
      status: 'draft',
    },
    create: {
      teacherId,
      schoolId,
      monthYear,
      activitiesCount: stats.activitiesCount,
      attendanceRate: stats.attendanceRate,
      studentPerformanceSummary,
      challengesFaced,
      plansNextMonth,
      status: 'draft',
    },
  });

  await auditLog({
    userId: teacherId,
    action: 'MONTHLY_REPORT_SAVE',
    targetTable: 'MonthlyReport',
    targetId: report.id,
    meta: { monthYear },
    ip: req.ip,
  });

  send(res, 200, { report, stats });
}

// PATCH /api/teacher/monthly-report/:id/submit
export async function submitMonthlyReport(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;
  const schoolId = req.user!.schoolId;

  const existing = await prisma.monthlyReport.findFirst({ where: { id: req.params.id, teacherId } });
  if (!existing) {
    send(res, 404, undefined, 'Monthly report not found');
    return;
  }
  if (!EDITABLE_REPORT_STATUSES.includes(existing.status)) {
    send(res, 409, undefined, `This report is already ${existing.status}.`);
    return;
  }

  const report = await prisma.monthlyReport.update({
    where: { id: existing.id },
    data: { status: 'submitted' },
  });

  if (schoolId) {
    const teacherProfile = await prisma.teacherProfile.findUnique({ where: { userId: teacherId } });
    if (teacherProfile) {
      const coordinators = await findWingCoordinators(schoolId, teacherProfile.wing);
      if (coordinators.length > 0) {
        await prisma.notification.createMany({
          data: coordinators.map((c) => ({
            userId: c.id,
            type: 'MONTHLY_REPORT_SUBMITTED',
            message: `A monthly report for ${monthLabel(report.monthYear)} was submitted and needs review.`,
          })),
        });
      }
    }
  }

  await auditLog({
    userId: teacherId,
    action: 'MONTHLY_REPORT_SUBMIT',
    targetTable: 'MonthlyReport',
    targetId: report.id,
    ip: req.ip,
  });

  send(res, 200, report);
}

// =================================================================
// Leave Requests — reviewing requests from students in the teacher's classes
// =================================================================

// GET /api/teacher/leave-requests?status=pending&class=<classId>
// Only class teachers receive/see student leave requests — a subject
// teacher has no reason to review a leave application.
export async function getTeacherLeaveRequests(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;
  const classIds = await getMyClassTeacherClassIds(teacherId);
  if (classIds.length === 0) {
    send(res, 200, { requests: [] });
    return;
  }

  const { status, class: classFilter } = req.query;
  const filteredClassIds =
    typeof classFilter === 'string' && classIds.includes(classFilter) ? [classFilter] : classIds;

  const requests = await prisma.leaveRequest.findMany({
    where: {
      status: status && status !== 'all' ? (String(status) as 'pending' | 'approved' | 'rejected') : undefined,
      requester: { studentProfile: { classId: { in: filteredClassIds } } },
    },
    include: {
      requester: {
        select: {
          name: true,
          studentProfile: { select: { rollNo: true, class: { select: { id: true, number: true, section: true } } } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  send(res, 200, {
    requests: requests.map((r) => ({
      id: r.id,
      studentName: r.requester.name,
      rollNo: r.requester.studentProfile?.rollNo ?? '—',
      classId: r.requester.studentProfile?.class.id ?? null,
      classLabel: r.requester.studentProfile
        ? `${r.requester.studentProfile.class.number}-${r.requester.studentProfile.class.section}`
        : '—',
      reason: r.reason,
      startDate: r.startDate,
      endDate: r.endDate,
      status: r.status,
      reviewNote: r.reviewNote,
    })),
  });
}

const reviewLeaveRequestSchema = z.object({
  action: z.enum(['approved', 'rejected']),
  reviewNote: z.string().max(1000).optional(),
});

// PATCH /api/teacher/leave-requests/:id/review
export async function reviewTeacherLeaveRequest(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;

  const parsed = reviewLeaveRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    send(res, 400, undefined, 'Invalid review data');
    return;
  }

  const classIds = await getMyClassTeacherClassIds(teacherId);
  const existing = await prisma.leaveRequest.findFirst({
    where: { id: req.params.id, requester: { studentProfile: { classId: { in: classIds } } } },
    include: { requester: { select: { id: true, name: true, schoolId: true } } },
  });
  if (!existing) {
    send(res, 404, undefined, 'Leave request not found');
    return;
  }

  const { action, reviewNote } = parsed.data;
  if (existing.status === action) {
    send(res, 409, undefined, `This request is already ${action}.`);
    return;
  }
  // The school admin has the final word.
  if (existing.reviewedBy && existing.reviewedBy !== teacherId) {
    const reviewer = await prisma.user.findUnique({ where: { id: existing.reviewedBy }, select: { role: true } });
    if (reviewer?.role === 'school_admin') {
      send(res, 409, undefined, 'The school admin has already decided this request.');
      return;
    }
  }

  const updated = await prisma.leaveRequest.update({
    where: { id: existing.id },
    data: { status: action, reviewNote, reviewedBy: teacherId, reviewedAt: new Date() },
  });

  if (action === 'approved') {
    await applyLeaveAttendance(updated);
  } else if (existing.status === 'approved') {
    await removeLeaveAttendance(updated);
  }

  await prisma.notification.create({
    data: {
      userId: existing.requesterId,
      type: 'LEAVE_REQUEST_REVIEWED',
      message: `Your leave request (${dayRangeLabel(existing.startDate, existing.endDate)}) was ${action}.`,
    },
  });

  if (action === 'approved' && existing.requester.schoolId) {
    const school = await prisma.school.findUnique({
      where: { id: existing.requester.schoolId },
      select: { adminId: true },
    });
    if (school?.adminId) {
      await prisma.notification.create({
        data: {
          userId: school.adminId,
          type: 'LEAVE_REQUEST_APPROVED',
          message: `${existing.requester.name}'s leave request was approved by their teacher.`,
        },
      });
    }
  }

  await auditLog({
    userId: teacherId,
    action: 'LEAVE_REQUEST_REVIEWED',
    targetTable: 'LeaveRequest',
    targetId: updated.id,
    meta: { action, reviewNote },
    ip: req.ip,
  });

  send(res, 200, updated);
}

// =================================================================
// AI Grade Suggestion
// GET /api/teacher/activities/:id/grade-suggestion
// =================================================================

function mean(nums: number[]): number {
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function stdDev(nums: number[], avg: number): number {
  const variance = nums.reduce((sum, n) => sum + (n - avg) ** 2, 0) / nums.length;
  return Math.sqrt(variance);
}

function median(nums: number[]): number {
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export async function getGradeSuggestion(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;
  const { id } = req.params;

  const activity = await prisma.activity.findFirst({
    where: { id, createdById: teacherId },
    include: {
      submissions: { include: { grade: true } },
    },
  });
  if (!activity) {
    send(res, 404, undefined, 'Activity not found');
    return;
  }

  const totalSubmissions = activity.submissions.length;
  const gradedSubmissions = activity.submissions.filter((s) => s.grade);
  const gradedCount = gradedSubmissions.length;
  const ungradedCount = totalSubmissions - gradedCount;

  if (gradedCount < 3) {
    send(res, 200, {
      activityId: id,
      totalSubmissions,
      gradedCount,
      ungradedCount,
      suggestion: null,
      reason: 'Need at least 3 graded submissions for AI suggestion',
    });
    return;
  }

  const marks = gradedSubmissions.map((s) => s.grade!.marks);
  const avg = mean(marks);
  const sd = stdDev(marks, avg);
  const med = median(marks);

  const distribution = { excellent: 0, good: 0, average: 0, needsWork: 0 };
  for (const m of marks) {
    if (m > avg + sd) distribution.excellent += 1;
    else if (m >= avg) distribution.good += 1;
    else if (m >= avg - sd) distribution.average += 1;
    else distribution.needsWork += 1;
  }

  send(res, 200, {
    activityId: id,
    totalSubmissions,
    gradedCount,
    ungradedCount,
    stats: {
      mean: Math.round(avg * 10) / 10,
      stdDev: Math.round(sd * 10) / 10,
      min: Math.min(...marks),
      max: Math.max(...marks),
      median: med,
    },
    suggestion: {
      excellent: `Above ${Math.round((avg + sd) * 10) / 10} marks`,
      good: `${Math.round(avg * 10) / 10} to ${Math.round((avg + sd) * 10) / 10} marks`,
      average: `${Math.round((avg - sd) * 10) / 10} to ${Math.round(avg * 10) / 10} marks`,
      needsWork: `Below ${Math.round((avg - sd) * 10) / 10} marks`,
    },
    distribution,
  });
}

// =================================================================
// Teacher's own leave applications — separate from student LeaveRequest.
// Teacher applies to their wing coordinator; a coordinator applying for
// their own leave skips straight to admin instead.
// =================================================================

const teacherLeaveSchema = z.object({
  fromDate: dateString,
  toDate: dateString,
  reason: z.string().min(1),
});

export async function createTeacherLeave(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;
  const schoolId = req.user!.schoolId;
  if (!schoolId) {
    send(res, 403, undefined, 'No school assigned to this account');
    return;
  }

  const parsed = teacherLeaveSchema.safeParse(req.body);
  if (!parsed.success) {
    send(res, 400, undefined, 'Invalid leave application data');
    return;
  }
  const { fromDate, toDate, reason } = parsed.data;

  const fromD = new Date(fromDate);
  const toD = new Date(toDate);
  if (Number.isNaN(fromD.getTime()) || Number.isNaN(toD.getTime()) || toD < fromD) {
    send(res, 400, undefined, 'Invalid date range');
    return;
  }

  const leave = await prisma.teacherLeave.create({
    data: { teacherId, schoolId, fromDate: fromD, toDate: toD, reason },
  });

  await auditLog({
    userId: teacherId,
    action: 'TEACHER_LEAVE_SUBMITTED',
    targetTable: 'TeacherLeave',
    targetId: leave.id,
    ip: req.ip,
  });

  // Best-effort notification — the application itself already succeeded.
  try {
    const [requesterProfile, requesterUser] = await Promise.all([
      prisma.teacherProfile.findUnique({ where: { userId: teacherId } }),
      prisma.user.findUnique({ where: { id: teacherId }, select: { name: true } }),
    ]);

    if (requesterProfile?.isCoordinator) {
      // A coordinator's own leave goes straight to admin.
      const admins = await prisma.user.findMany({
        where: { schoolId, role: 'school_admin', isActive: true },
        select: { id: true },
      });
      await prisma.notification.createMany({
        data: admins.map((a) => ({
          userId: a.id,
          type: 'TEACHER_LEAVE_SUBMITTED',
          message: `${requesterUser?.name ?? 'A coordinator'} applied for leave (${dayRangeLabel(fromD, toD)}).`,
        })),
      });
    } else if (requesterProfile?.wing) {
      const coordinators = await prisma.user.findMany({
        where: {
          schoolId,
          role: 'coordinator',
          isActive: true,
          teacherProfile: { coordinatorWing: { in: [requesterProfile.wing, 'both'] } },
        },
        select: { id: true },
      });
      await prisma.notification.createMany({
        data: coordinators.map((c) => ({
          userId: c.id,
          type: 'TEACHER_LEAVE_SUBMITTED',
          message: `${requesterUser?.name ?? 'A teacher'} applied for leave (${dayRangeLabel(fromD, toD)}).`,
        })),
      });
    }
  } catch (err) {
    console.error('[createTeacherLeave] Failed to notify reviewer', { leaveId: leave.id, err });
  }

  send(res, 201, leave);
}

export async function getMyTeacherLeaves(req: AuthRequest, res: Response): Promise<void> {
  const teacherId = req.user!.userId;

  const leaves = await prisma.teacherLeave.findMany({
    where: { teacherId },
    orderBy: { createdAt: 'desc' },
  });

  send(res, 200, { leaves });
}
