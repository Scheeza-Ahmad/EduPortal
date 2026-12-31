import { prisma } from '../src/utils/prisma';
import { createSchool, day, signIn, storedDay, TestSchool } from './support/school';

type Session = Awaited<ReturnType<typeof signIn>>;
let a: TestSchool;
let teacher: Session;
let student: Session;

beforeAll(async () => {
  a = await createSchool('Classroom School');
  [teacher, student] = [await signIn(a.teacher), await signIn(a.student)];
});

async function createActivity(extra: object = {}): Promise<string> {
  const res = await teacher.post('/api/teacher/activities', {
    subjectId: a.math.id,
    type: 'assignment',
    title: 'Fractions',
    dueDate: day(2),
    totalMarks: 20,
    isDraft: false,
    ...extra,
  });
  expect(res.status).toBe(201);
  return res.body.data.id;
}

describe('attendance', () => {
  const mark = (date: string, status: string, session = teacher, studentId = a.student.id) =>
    session.post('/api/teacher/attendance', { subjectId: a.math.id, date, records: [{ studentId, status }] });

  it('is saved for the Pakistan day, and marking again corrects it', async () => {
    expect((await mark(day(), 'absent')).status).toBe(200);
    expect((await mark(day(), 'late')).status).toBe(200);
    const rows = await prisma.attendance.findMany({ where: { studentId: a.student.id } });
    expect(rows.map((r) => [r.date.toISOString(), r.status])).toEqual([[`${day()}T00:00:00.000Z`, 'late']]);
  });

  it('counts a late student as present', async () => {
    const res = await student.get('/api/student/attendance').expect(200);
    expect(JSON.stringify(res.body.data)).toContain('100');
  });

  it('refuses the future, a wrong date and a wrong status', async () => {
    expect((await mark(day(1), 'present')).status).toBe(400);
    expect((await mark('2026-02-31', 'present')).status).toBe(400);
    expect((await mark(day(), 'sleeping')).status).toBe(400);
  });

  it('is only for the class teacher', async () => {
    await prisma.class.update({ where: { id: a.schoolClass.id }, data: { classTeacherId: a.otherTeacher.id } });
    expect((await mark(day(), 'present')).status).toBe(403);
    await prisma.class.update({ where: { id: a.schoolClass.id }, data: { classTeacherId: a.teacher.id } });
  });
});

describe('report card without grades', () => {
  it('has no overall grade, instead of an F', async () => {
    const own = await student.get('/api/student/grade-card').expect(200);
    const admin = await signIn(a.admin);
    const office = await admin.get(`/api/admin/report-cards/${a.student.id}`).expect(200);
    for (const card of [own.body.data, office.body.data]) {
      expect(card).toMatchObject({ subjects: [], overallPercentage: null, overallGrade: null });
    }
  });
});

describe('homework', () => {
  it('goes from the teacher to the student and back with a grade', async () => {
    const id = await createActivity();
    const list = await student.get('/api/student/activities').expect(200);
    expect(JSON.stringify(list.body)).toContain(id);
    expect(await prisma.notification.count({ where: { userId: a.student.id, message: { contains: 'Fractions' } } })).toBe(1);

    const handedIn = await student.post(`/api/student/submit/${id}`, { textContent: 'My answer' });
    expect(handedIn.status).toBe(201);
    expect((await student.post(`/api/student/submit/${id}`, { textContent: 'Again' })).status).toBe(400);

    const grade = (marks: number) => teacher.patch(`/api/teacher/submissions/${handedIn.body.data.id}/grade`, { marks });
    expect((await grade(21)).status).toBe(400);
    expect((await grade(-1)).status).toBe(400);
    expect((await grade(18)).status).toBe(200);

    const grades = await student.get('/api/student/grades').expect(200);
    expect(JSON.stringify(grades.body)).toContain('Fractions');
    const card = await student.get('/api/student/grade-card').expect(200);
    expect(card.body.data).toMatchObject({ overallPercentage: 90, overallGrade: 'A+' });
    expect(await prisma.notification.count({ where: { userId: a.student.id, type: 'GRADED' } })).toBe(1);
  });

  it('is hidden while it is a draft, and gone once deleted', async () => {
    const draft = await createActivity({ title: 'Draft quiz', isDraft: true });
    const deleted = await createActivity({ title: 'Deleted quiz' });
    expect((await teacher.del(`/api/teacher/activities/${deleted}`)).status).toBe(200);
    const list = JSON.stringify((await student.get('/api/student/activities')).body);
    for (const id of [draft, deleted]) {
      expect(list).not.toContain(id);
      expect((await student.post(`/api/student/submit/${id}`, { textContent: 'Hello' })).status).toBe(404);
    }
    // Soft delete: the row stays.
    expect((await prisma.activity.findUniqueOrThrow({ where: { id: deleted } })).isActive).toBe(false);
  });

  it('closes at the deadline, before the hourly job has run', async () => {
    const id = await createActivity({ title: 'Late work' });
    await prisma.activity.update({ where: { id }, data: { dueDate: new Date(Date.now() - 1000) } });
    expect((await student.post(`/api/student/submit/${id}`, { textContent: 'Sorry' })).status).toBe(400);
  });

  it('refuses an empty answer and a link that is not a file', async () => {
    const id = await createActivity({ title: 'Links' });
    expect((await student.post(`/api/student/submit/${id}`, {})).status).toBe(400);
    expect((await student.post(`/api/student/submit/${id}`, { fileUrl: 'javascript:alert(1)' })).status).toBe(400);
  });
});

describe('student leave', () => {
  it('is decided by the class teacher, and the student is told', async () => {
    const asked = await student.post('/api/student/leave-request', { reason: 'Wedding', fromDate: day(3), toDate: day(4) });
    expect(asked.status).toBe(201);
    const leave = await prisma.leaveRequest.findFirstOrThrow({ where: { requesterId: a.student.id } });
    const review = (session: Session) => session.patch(`/api/teacher/leave-requests/${leave.id}/review`, { action: 'approved' });
    expect((await review(await signIn(a.otherTeacher))).status).toBeGreaterThanOrEqual(400);
    expect((await review(teacher)).status).toBe(200);
    const days = await prisma.attendance.findMany({ where: { studentId: a.student.id, status: 'leave' }, orderBy: { date: 'asc' } });
    expect(days.every((d) => d.date >= storedDay(3) && d.date <= storedDay(4))).toBe(true);
    expect(await prisma.notification.count({ where: { userId: a.student.id, message: { contains: 'approved' } } })).toBe(1);
  });
});
