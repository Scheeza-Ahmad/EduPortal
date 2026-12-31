import { startJobs } from '../src/jobs';
import { prisma } from '../src/utils/prisma';
import { sentEmails } from './__mocks__/resend';
import { createSchool, createUser, storedDay, TestSchool } from './support/school';

type Job = { expression: string; run: () => Promise<void>; timezone?: string };
const mockJobs: Job[] = [];
jest.mock('node-cron', () => ({
  __esModule: true,
  default: {
    schedule: (expression: string, run: () => Promise<void>, options?: { timezone?: string }) =>
      mockJobs.push({ expression, run, timezone: options?.timezone }),
  },
}));

let a: TestSchool;
let errors: jest.SpyInstance;

beforeAll(async () => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await createUser('super_admin', null);
  a = await createSchool('Jobs School');
  startJobs();
});

afterEach(() => errors.mockClear());

const runAll = async (expression: string) => {
  for (const job of mockJobs.filter((j) => j.expression === expression)) await job.run();
};

it('starts every job on Pakistan time', () => {
  expect(mockJobs.length).toBeGreaterThanOrEqual(17);
  expect(new Set(mockJobs.map((j) => j.timezone))).toEqual(new Set(['Asia/Karachi']));
});

it('closes past work and reminds once about work that is due soon', async () => {
  const activity = (title: string, hours: number) =>
    prisma.activity.create({
      data: { subjectId: a.math.id, createdById: a.teacher.id, type: 'quiz', title, totalMarks: 10, dueDate: new Date(Date.now() + hours * 3_600_000) },
    });
  const [past, soon, later] = await Promise.all([activity('Past', -1), activity('Soon', 1.5), activity('Later', 60)]);
  await runAll('0 * * * *');
  await runAll('0 * * * *');

  const locked = await prisma.activity.findMany({ where: { id: { in: [past.id, soon.id, later.id] }, isLocked: true } });
  expect(locked.map((x) => x.title)).toEqual(['Past']);
  const reminders = await prisma.notification.findMany({ where: { userId: a.student.id } });
  expect(reminders.map((n) => n.message)).toEqual(['"Soon" (Math) is due in 2 hours.']);
});

it('runs every job on a school with data without an error', async () => {
  const work = await prisma.activity.create({
    data: { subjectId: a.math.id, createdById: a.teacher.id, type: 'quiz', title: 'Old <b>quiz</b>', totalMarks: 10, dueDate: storedDay(-6) },
  });
  const [graded] = await Promise.all(
    [a.student, a.classmate].map((s) =>
      prisma.submission.create({ data: { activityId: work.id, studentId: s.profileId, studentUserId: s.id, textContent: 'Done', submittedAt: storedDay(-5) } })
    )
  );
  await prisma.grade.create({ data: { submissionId: graded.id, studentId: a.student.profileId, marks: 7 } });
  await prisma.attendance.createMany({
    data: [1, 2, 3].map((n) => ({ studentId: a.student.id, subjectId: a.math.id, date: storedDay(-n), status: 'absent' as const })),
  });

  for (const job of mockJobs) await job.run();
  // The backup and the storage check complain that Cloudinary is not set up.
  const unexpected = errors.mock.calls.map((call) => call.map(String).join(' ')).filter((text) => !/cloudinary|storageWarning/i.test(text));
  expect(unexpected).toEqual([]);
  expect(sentEmails.length).toBeGreaterThan(0);
  for (const email of sentEmails) {
    expect(email.html).not.toContain('<b>quiz</b>'); // what people type is escaped
    expect(`${email.subject} ${email.html}`).not.toMatch(/undefined|NaN|\[object|Invalid Date/);
  }
});
