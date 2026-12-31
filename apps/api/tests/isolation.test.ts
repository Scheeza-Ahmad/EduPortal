import { prisma } from '../src/utils/prisma';
import { createSchool, day, signIn, storedDay, TestSchool } from './support/school';

let a: TestSchool;
let b: TestSchool;
let quizId: string;
let leaveId: string;
let structureId: string;
let feeId: string;

beforeAll(async () => {
  [a, b] = await Promise.all([createSchool('Al Noor'), createSchool('City Grammar')]);
  const quiz = await prisma.activity.create({
    data: { subjectId: a.math.id, createdById: a.teacher.id, type: 'quiz', title: 'Al Noor quiz', dueDate: storedDay(3), totalMarks: 10 },
  });
  const leave = await prisma.leaveRequest.create({
    data: { requesterId: a.student.id, reason: 'Fever', startDate: storedDay(1), endDate: storedDay(2) },
  });
  const structure = await prisma.feeStructure.create({
    data: {
      schoolId: a.school.id,
      classNumber: 5,
      monthYear: '2026-11',
      baseFee: 5000,
      dueDate: storedDay(5),
      studentFees: {
        create: { studentId: a.student.id, schoolId: a.school.id, baseFee: 5000, netPayable: 5000, totalDue: 5000, dueDate: storedDay(5) },
      },
    },
    include: { studentFees: true },
  });
  [quizId, leaveId, structureId, feeId] = [quiz.id, leave.id, structure.id, structure.studentFees[0].id];
});

type Session = Awaited<ReturnType<typeof signIn>>;
type Attempt = [what: string, request: (s: Session) => Promise<{ status: number }>];

/** Refused, in whichever way: the id is unknown to this school. */
async function expectAllRefused(session: Session, attempts: Attempt[]) {
  for (const [what, request] of attempts) {
    const { status } = await request(session);
    expect([what, [400, 403, 404].includes(status) ? 'refused' : status]).toEqual([what, 'refused']);
  }
}

describe("another school's records", () => {
  it('are out of reach for a school admin', async () => {
    await expectAllRefused(await signIn(b.admin), [
      ['edit student', (s) => s.patch(`/api/admin/students/${a.student.id}`, { name: 'Changed' })],
      ['delete student', (s) => s.del(`/api/admin/students/${a.student.id}`)],
      ['edit teacher', (s) => s.patch(`/api/admin/teachers/${a.teacher.id}`, { name: 'Changed' })],
      ['delete teacher', (s) => s.del(`/api/admin/teachers/${a.teacher.id}`)],
      ['make coordinator', (s) => s.patch(`/api/admin/teachers/${a.teacher.id}/coordinator`, { isCoordinator: true, coordinatorWing: 'junior' })],
      ['remove coordinator', (s) => s.del(`/api/admin/coordinators/${a.coordinator.id}`)],
      ['edit class', (s) => s.patch(`/api/admin/classes/${a.schoolClass.id}`, { section: 'Z' })],
      ['delete class', (s) => s.del(`/api/admin/classes/${a.schoolClass.id}`)],
      ['use their class teacher', (s) => s.post('/api/admin/classes', { number: 3, section: 'Q', classTeacherId: a.teacher.id })],
      ['edit subject', (s) => s.patch(`/api/admin/subjects/${a.math.id}`, { name: 'Changed' })],
      ['delete subject', (s) => s.del(`/api/admin/subjects/${a.math.id}`)],
      ['see timetable', (s) => s.get(`/api/admin/timetable/${a.schoolClass.id}`)],
      ['see report card', (s) => s.get(`/api/admin/report-cards/${a.student.id}`)],
      ['see class report cards', (s) => s.get(`/api/admin/report-cards/bulk/${a.schoolClass.id}`)],
      ['edit finance officer', (s) => s.patch(`/api/admin/finance/users/${a.finance.id}`, { name: 'Changed' })],
      ['review leave', (s) => s.patch(`/api/admin/leave-requests/${leaveId}/review`, { action: 'approved' })],
    ]);
  });

  it('are out of reach for a teacher', async () => {
    const attendance = (subjectId: string, studentId: string) => ({ subjectId, date: day(), records: [{ studentId, status: 'absent' }] });
    await expectAllRefused(await signIn(b.teacher), [
      ['see activity', (s) => s.get(`/api/teacher/activities/${quizId}`)],
      ['edit activity', (s) => s.patch(`/api/teacher/activities/${quizId}`, { title: 'Changed' })],
      ['delete activity', (s) => s.del(`/api/teacher/activities/${quizId}`)],
      ['see submissions', (s) => s.get(`/api/teacher/submissions/${quizId}`)],
      ['see class', (s) => s.get(`/api/teacher/classes/${a.schoolClass.id}`)],
      ['mark their subject', (s) => s.post('/api/teacher/attendance', attendance(a.math.id, a.student.id))],
      ['mark their student in own subject', (s) => s.post('/api/teacher/attendance', attendance(b.math.id, a.student.id))],
      ['review leave', (s) => s.patch(`/api/teacher/leave-requests/${leaveId}/review`, { action: 'approved' })],
      ['post to class', (s) => s.post('/api/teacher/announcements', { title: 'Hi', body: 'Hi', classId: a.schoolClass.id })],
    ]);
  });

  it('are out of reach for coordinator, finance and student', async () => {
    await expectAllRefused(await signIn(b.coordinator), [
      ['see teacher', (s) => s.get(`/api/coordinator/teachers/${a.teacher.id}`)],
      ['remind teacher', (s) => s.post(`/api/coordinator/teachers/${a.teacher.id}/remind`)],
    ]);
    await expectAllRefused(await signIn(b.finance), [
      ['sync fees', (s) => s.post(`/api/finance/fee-structure/${structureId}/sync`)],
      ['price a fee', (s) => s.get(`/api/finance/payments/${feeId}/quote`)],
      ['take payment', (s) => s.post(`/api/finance/payments/${feeId}`, { amount: 5000 })],
    ]);
    await expectAllRefused(await signIn(b.student), [
      ['hand in work', (s) => s.post(`/api/student/submit/${quizId}`, { textContent: 'Hello' })],
      ['see subject', (s) => s.get(`/api/student/subjects/${a.math.id}/activities`)],
    ]);
  });

  it('are missing from lists and search', async () => {
    const admin = await signIn(b.admin);
    const students = await admin.get('/api/admin/students?limit=100').expect(200);
    expect(JSON.stringify(students.body)).toContain(b.student.id);
    expect(JSON.stringify(students.body)).not.toContain(a.student.id);
    const search = await admin.get('/api/admin/search?q=Hamza').expect(200);
    expect(JSON.stringify(search.body)).not.toContain(a.student.id);
    const fees = await (await signIn(b.finance)).get('/api/finance/student-fees?monthYear=2026-11').expect(200);
    expect(JSON.stringify(fees.body)).not.toContain(feeId);
  });

  it('were not changed by any of this', async () => {
    const [student, quiz, fee] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: a.student.id } }),
      prisma.activity.findUniqueOrThrow({ where: { id: quizId } }),
      prisma.studentFee.findUniqueOrThrow({ where: { id: feeId } }),
    ]);
    expect([student.name, student.isActive, quiz.title, quiz.isActive, fee.status]).toEqual(['Hamza Tariq', true, 'Al Noor quiz', true, 'unpaid']);
    expect(await prisma.attendance.count({ where: { studentId: a.student.id } })).toBe(0);
  });
});

describe('inside one school', () => {
  it("keeps a teacher out of another teacher's class", async () => {
    await expectAllRefused(await signIn(a.otherTeacher), [
      ['see activity', (s) => s.get(`/api/teacher/activities/${quizId}`)],
      ['see class', (s) => s.get(`/api/teacher/classes/${a.schoolClass.id}`)],
      ['mark attendance', (s) => s.post('/api/teacher/attendance', { subjectId: a.math.id, date: day(), records: [{ studentId: a.student.id, status: 'absent' }] })],
    ]);
  });
});
