import bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { Prisma, Role, User } from '@prisma/client';
import { app } from '../../src/app';
import { prisma } from '../../src/utils/prisma';
import { dateOnly, pktDateKey, addDays } from '../../src/utils/time';

export const PASSWORD = 'Passw0rd!';
const passwordHash = bcrypt.hashSync(PASSWORD, 4); // 4 rounds: quick, only for tests

/** Signs in through the API, so tests use the tokens real users get. */
export async function signIn(user: { email: string }, password = PASSWORD) {
  const res = await request(app).post('/api/auth/login').send({ email: user.email, password });
  if (res.status !== 200) throw new Error(`Sign-in of ${user.email} failed: ${res.status} ${res.body.error}`);
  const token: string = res.body.data.accessToken;
  const call = (method: 'get' | 'post' | 'patch' | 'delete') => (path: string, body?: object) => {
    const req = request(app)[method](path).set('Authorization', `Bearer ${token}`);
    return body ? req.send(body) : req;
  };
  return { token, get: call('get'), post: call('post'), patch: call('patch'), del: call('delete') };
}

export async function createUser(role: Role, schoolId: string | null, extra: Partial<Prisma.UserUncheckedCreateInput> = {}): Promise<User> {
  return prisma.user.create({
    data: { name: `Test ${role}`, email: `${role}.${randomUUID()}@test.pk`, password: passwordHash, role, schoolId, ...extra },
  });
}

export async function createStudent(schoolId: string, classId: string, rollNo: string, name: string) {
  const user = await createUser('student', schoolId, { name });
  const profile = await prisma.studentProfile.create({ data: { userId: user.id, classId, rollNo } });
  return { ...user, profileId: profile.id };
}

/**
 * One school with class 5-A: its class teacher (who teaches Math there), a
 * teacher without any class, a coordinator, a finance officer, an admin and
 * two students. Every test file makes its own, so files can run side by side.
 */
export async function createSchool(name: string) {
  const school = await prisma.school.create({ data: { name, city: 'Lahore', featureAiInsights: true } });
  await prisma.schoolSettings.create({ data: { schoolId: school.id } });

  const [admin, teacher, otherTeacher, coordinator, finance] = await Promise.all([
    createUser('school_admin', school.id),
    createUser('teacher', school.id),
    createUser('teacher', school.id),
    createUser('coordinator', school.id),
    createUser('finance', school.id),
  ]);
  await prisma.teacherProfile.createMany({
    data: [
      { userId: teacher.id, wing: 'junior', isClassTeacher: true },
      { userId: otherTeacher.id, wing: 'junior' },
      { userId: coordinator.id, wing: 'junior', isCoordinator: true, coordinatorWing: 'junior' },
    ],
  });

  const schoolClass = await prisma.class.create({
    data: { schoolId: school.id, number: 5, section: 'A', wing: 'junior', classTeacherId: teacher.id },
  });
  const math = await prisma.subject.create({
    data: { name: 'Math', classId: schoolClass.id, teacherId: teacher.id, creditHours: 5 },
  });
  const [student, classmate] = await Promise.all([
    createStudent(school.id, schoolClass.id, '1', 'Hamza Tariq'),
    createStudent(school.id, schoolClass.id, '2', 'Fatima Noor'),
  ]);

  return { school, schoolClass, math, admin, teacher, otherTeacher, coordinator, finance, student, classmate };
}

export type TestSchool = Awaited<ReturnType<typeof createSchool>>;

/** The PKT calendar day `offset` days from today, as "YYYY-MM-DD". */
export function day(offset = 0): string {
  return pktDateKey(addDays(new Date(), offset));
}

/** The same day in the form the database stores. */
export function storedDay(offset = 0): Date {
  return dateOnly(day(offset));
}
