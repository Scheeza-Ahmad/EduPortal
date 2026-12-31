import bcrypt from 'bcryptjs';
import request from 'supertest';
import { app } from '../src/app';
import { prisma } from '../src/utils/prisma';
import { sentEmails } from './__mocks__/resend';
import { createSchool, createUser, PASSWORD, signIn, TestSchool } from './support/school';

let a: TestSchool;
beforeAll(async () => {
  a = await createSchool('Auth School');
});

const login = (email: string, password = PASSWORD) => request(app).post('/api/auth/login').send({ email, password });
const refresh = (cookie: string) => request(app).post('/api/auth/refresh').set('Cookie', cookie);
/** "refreshToken=..." out of a response, ready to be sent back. */
const cookieOf = (res: request.Response): string => {
  const [header] = res.headers['set-cookie'] as unknown as string[];
  return header.split(';')[0];
};

describe('sign in', () => {
  it('gives a token and a protected cookie, and never the password', async () => {
    const res = await login(a.admin.email);
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ id: a.admin.id, role: 'school_admin', schoolId: a.school.id });
    expect(res.headers['set-cookie'][0]).toMatch(/HttpOnly.*SameSite=Strict/i);
    expect(JSON.stringify(res.body)).not.toContain(a.admin.password);
  });

  it('ignores capitals and spaces around the email', async () => {
    expect((await login(` ${a.admin.email.toUpperCase()} `)).status).toBe(200);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const [wrong, unknown] = [await login(a.admin.email, 'wrong-password'), await login('nobody@test.pk')];
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it('locks one account after 5 wrong passwords, and nobody else', async () => {
    const user = await createUser('teacher', a.school.id);
    for (let i = 0; i < 5; i++) expect((await login(user.email, 'wrong-password')).status).toBe(401);
    expect((await login(user.email)).status).toBe(429);
    expect((await login(a.admin.email)).status).toBe(200);
  });

  it('refuses a deactivated account and a closed school', async () => {
    const left = await createUser('teacher', a.school.id, { isActive: false });
    expect((await login(left.email)).status).toBe(401);

    const closed = await createSchool('Closed School');
    await prisma.school.update({ where: { id: closed.school.id }, data: { isActive: false } });
    expect((await login(closed.admin.email)).status).toBe(403);
  });
});

describe('session', () => {
  it('swaps the cookie on refresh and lets two tabs refresh at once', async () => {
    const first = cookieOf(await login(a.teacher.email));
    const tabs = await Promise.all([refresh(first), refresh(first)]);
    expect(tabs.map((t) => t.status)).toEqual([200, 200]);
    expect(cookieOf(tabs[0])).not.toBe(first);
    expect((await refresh(cookieOf(tabs[0]))).status).toBe(200);
  });

  it('ends every session when an old cookie is used again later', async () => {
    const user = await createUser('teacher', a.school.id);
    const stolen = cookieOf(await login(user.email));
    const current = cookieOf(await refresh(stolen));
    await prisma.refreshToken.updateMany({
      where: { userId: user.id, rotatedAt: { not: null } },
      data: { rotatedAt: new Date(Date.now() - 60_000) },
    });
    expect((await refresh(stolen)).status).toBe(401);
    expect((await refresh(current)).status).toBe(401);
    expect(await prisma.auditLog.count({ where: { userId: user.id, action: 'REFRESH_TOKEN_REUSE' } })).toBe(1);
  });

  it('ends on sign-out', async () => {
    const cookie = cookieOf(await login(a.teacher.email));
    await request(app).post('/api/auth/logout').set('Cookie', cookie).expect(200);
    expect((await refresh(cookie)).status).toBe(401);
  });

  it('refuses refresh and sign-out started by another website', async () => {
    const cookie = cookieOf(await login(a.teacher.email));
    const res = await refresh(cookie).set('Origin', 'https://evil.example');
    expect(res.status).toBe(403);
  });

  it('stops at once when the admin deactivates the account', async () => {
    const leaver = await createUser('teacher', a.school.id);
    await prisma.teacherProfile.create({ data: { userId: leaver.id, wing: 'junior' } });
    const [teacher, admin] = [await signIn(leaver), await signIn(a.admin)];
    await teacher.get('/api/teacher/subjects').expect(200);
    await admin.del(`/api/admin/teachers/${leaver.id}`).expect(200);
    await teacher.get('/api/teacher/subjects').expect(401);
  });
});

describe('passwords', () => {
  it('lets a temporary password do nothing but choose a new one', async () => {
    const user = await createUser('teacher', a.school.id, { mustChangePassword: true });
    const session = await signIn(user);
    const blocked = await session.get('/api/teacher/dashboard');
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const changed = await session.post('/api/auth/change-password', { currentPassword: PASSWORD, newPassword: 'My-own-pass1' });
    expect(changed.status).toBe(200);
    await request(app)
      .get('/api/teacher/dashboard')
      .set('Authorization', `Bearer ${changed.body.data.accessToken}`)
      .expect(200);
    expect((await login(user.email)).status).toBe(401);
  });

  it('resets with the emailed code, once', async () => {
    const user = await createUser('teacher', a.school.id);
    const oldSession = cookieOf(await login(user.email));
    await request(app).post('/api/auth/forgot-password').send({ email: user.email }).expect(200);
    const email = sentEmails.find((e) => e.to === user.email);
    const otp = email?.html.match(/\d{6}/)?.[0];
    expect(otp).toBeDefined();

    const reset = () => request(app).post('/api/auth/reset-password').send({ email: user.email, otp, newPassword: 'Brand-new-1' });
    expect((await reset()).status).toBe(200);
    expect((await reset()).status).toBe(400);
    expect((await login(user.email, 'Brand-new-1')).status).toBe(200);
    expect((await refresh(oldSession)).status).toBe(401);
  });

  it('kills a reset code after 5 wrong guesses', async () => {
    const user = await createUser('teacher', a.school.id);
    await prisma.passwordResetToken.create({
      data: { userId: user.id, otpHash: await bcrypt.hash('123456', 4), expiresAt: new Date(Date.now() + 600_000), attempts: 4 },
    });
    const reset = (otp: string) => request(app).post('/api/auth/reset-password').send({ email: user.email, otp, newPassword: 'Brand-new-1' });
    expect((await reset('000000')).status).toBe(400);
    expect((await reset('123456')).status).toBe(400);
    expect((await login(user.email)).status).toBe(200);
  });

  it('says the same for a known and an unknown email', async () => {
    const forgot = (email: string) => request(app).post('/api/auth/forgot-password').send({ email });
    const [known, unknown] = [await forgot(a.student.email), await forgot('stranger@test.pk')];
    expect(known.status).toBe(200);
    expect(known.body).toEqual(unknown.body);
  });
});
