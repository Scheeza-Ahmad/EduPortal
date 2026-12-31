import request from 'supertest';
import { app } from '../src/app';
import { prisma } from '../src/utils/prisma';
import { sentEmails } from './__mocks__/resend';
import { createSchool, signIn, TestSchool } from './support/school';

let a: TestSchool;
let admin: Awaited<ReturnType<typeof signIn>>;
beforeAll(async () => {
  a = await createSchool('Admin School');
  admin = await signIn(a.admin);
});

describe('new accounts', () => {
  it('get a setup code by email, never a password', async () => {
    const email = `new.teacher.${Date.now()}@test.pk`;
    const created = await admin.post('/api/admin/teachers', { name: 'New Teacher', email, password: 'Typed-by-admin1', wing: 'junior' });
    expect(created.status).toBe(201);
    expect(JSON.stringify(created.body)).not.toMatch(/\$2[aby]\$/);

    // The email is sent after the answer.
    let welcome;
    for (let i = 0; i < 50 && !welcome; i++) {
      welcome = sentEmails.find((e) => e.to === email);
      if (!welcome) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(welcome?.html).not.toContain('Typed-by-admin1');
    const otp = welcome?.html.match(/\b\d{6}\b/)?.[0];
    await request(app).post('/api/auth/reset-password').send({ email, otp, newPassword: 'Chosen-by-me1' }).expect(200);
    await signIn({ email }, 'Chosen-by-me1');
  });

  it('cannot share an email, whatever its capitals', async () => {
    const res = await admin.post('/api/admin/teachers', { name: 'Copy', email: a.teacher.email.toUpperCase(), password: 'Passw0rd!', wing: 'junior' });
    expect([400, 409]).toContain(res.status);
  });
});

describe('deleting a student', () => {
  it('only switches the account off', async () => {
    await admin.del(`/api/admin/students/${a.classmate.id}`).expect(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: a.classmate.id } });
    expect(user.isActive).toBe(false);
    expect(await prisma.auditLog.count({ where: { userId: a.admin.id, targetId: a.classmate.id } })).toBe(1);
  });
});

describe('timetable settings', () => {
  const settings = {
    schoolStartTime: '08:00',
    schoolEndTime: '14:00',
    periodDuration: 45,
    breakStartTime: '10:30',
    breakDuration: 20,
    workingDays: ['monday', 'friday'],
  };

  it('can give one day its own times', async () => {
    const dayOverrides = { friday: { schoolEndTime: '12:00' } };
    const res = await admin.patch('/api/admin/school-settings/timetable', { ...settings, dayOverrides });
    expect([res.status, res.body.data?.dayOverrides]).toEqual([200, dayOverrides]);
  });

  it('refuse a day that ends before it starts, and a day that does not exist', async () => {
    const save = (dayOverrides: object) => admin.patch('/api/admin/school-settings/timetable', { ...settings, dayOverrides });
    expect((await save({ friday: { schoolEndTime: '07:00' } })).status).toBe(400);
    expect((await save({ holiday: { schoolEndTime: '12:00' } })).status).toBe(400);
  });
});
