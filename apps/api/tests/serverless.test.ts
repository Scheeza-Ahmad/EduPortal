/** What the API needs when it runs on Vercel: several copies, no clock. */
import request from 'supertest';
import { app } from '../src/app';
import { runHourlyJobs } from '../src/jobs';
import { isDueInHour } from '../src/jobs/schedule';
import { clearCount, countDown, countUp, removeOldCounts } from '../src/utils/counters';
import { prisma } from '../src/utils/prisma';
import { createSchool, TestSchool } from './support/school';

const MINUTE = 60_000;
let a: TestSchool;

beforeAll(async () => {
  a = await createSchool('Serverless School');
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
});

describe('counts in the database', () => {
  it('counts every one of many at the same moment', async () => {
    const counts = await Promise.all(Array.from({ length: 10 }, () => countUp('race', MINUTE)));
    expect(counts.map((c) => c.hits).sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    await countDown('race');
    expect((await countUp('race', MINUTE)).hits).toBe(10);
    await clearCount('race');
    expect((await countUp('race', MINUTE)).hits).toBe(1);
  });

  it('starts again when the time is over, and the end does not move', async () => {
    const first = await countUp('window', MINUTE);
    expect(first.resetAt.getTime()).toBeGreaterThan(Date.now() + MINUTE / 2);
    expect((await countUp('window', 10 * MINUTE)).resetAt).toEqual(first.resetAt);
    await countUp('over', -MINUTE);
    expect((await countUp('over', MINUTE)).hits).toBe(1);
    await countUp('old', -MINUTE);
    await removeOldCounts();
    expect(await prisma.counter.count({ where: { resetAt: { lt: new Date() } } })).toBe(0);
  });

  it('keeps no email or IP address in them', async () => {
    await request(app).post('/api/auth/login').send({ email: 'nobody@counter.test', password: 'wrong' });
    expect(JSON.stringify(await prisma.counter.findMany())).not.toMatch(/nobody|127\.0\.0\.1/);
  });
});

describe('sign-in limit', () => {
  const login = (password: string) => request(app).post('/api/auth/login').send({ email: a.student.email, password });

  it('holds when all tries come at once, and a right password does not use one up', async () => {
    for (let i = 0; i < 6; i += 1) expect((await login('Passw0rd!')).status).toBe(200);
    const answers = await Promise.all(Array.from({ length: 8 }, () => login('wrong')));
    expect(answers.map((r) => r.status).sort()).toEqual([401, 401, 401, 401, 401, 429, 429, 429]);
    expect((await login('Passw0rd!')).status).toBe(429);
  });
});

describe('hourly jobs', () => {
  // 1 Jan 2027 is a Friday; Pakistan is 5 hours ahead of UTC.
  it.each([
    ['0 15 * * *', '2027-01-01T10:01:00Z', true],
    ['0 15 * * *', '2027-01-01T15:01:00Z', false],
    ['0 * * * *', '2027-01-01T03:01:00Z', true],
    ['0 17 * * 5', '2027-01-01T12:01:00Z', true],
    ['0 17 * * 5', '2027-01-02T12:01:00Z', false],
    ['0 0 * * 0', '2027-01-02T19:01:00Z', true], // Sunday has begun in Pakistan only
    ['0 8 1 * *', '2027-02-01T03:01:00Z', true],
    ['0 */6 * * *', '2027-01-01T01:01:00Z', true],
    ['0 */6 * * *', '2027-01-01T02:01:00Z', false],
  ])('%s at %s: %s', (expression, at, due) => {
    expect(isDueInHour(expression, new Date(at))).toBe(due);
  });

  it('run once an hour, however often they are called', async () => {
    const activity = () =>
      prisma.activity.create({
        data: { subjectId: a.math.id, createdById: a.teacher.id, type: 'quiz', title: 'Past', totalMarks: 10, dueDate: new Date(Date.now() - MINUTE) },
      });
    const isLocked = async (id: string) => (await prisma.activity.findUniqueOrThrow({ where: { id } })).isLocked;
    const at = new Date('2027-01-01T03:01:00Z'); // 08:00 on a Friday: only the hourly ones
    const first = await activity();
    await runHourlyJobs(at);
    expect(await isLocked(first.id)).toBe(true);
    const second = await activity();
    await runHourlyJobs(new Date(at.getTime() + 5 * MINUTE));
    expect(await isLocked(second.id)).toBe(false);
  });

  it('can only be started with the secret', async () => {
    const run = (secret?: string) => {
      const req = request(app).post('/api/jobs/run');
      return secret === undefined ? req : req.set('Authorization', `Bearer ${secret}`);
    };
    delete process.env.CRON_SECRET;
    expect([(await run()).status, (await run('')).status, (await run('undefined')).status]).toEqual([401, 401, 401]);
    process.env.CRON_SECRET = 'the-secret';
    expect([(await run()).status, (await run('the-secre')).status]).toEqual([401, 401]);
  });
});
