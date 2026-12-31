import { Router } from 'express';
import request from 'supertest';
import { app } from '../src/app';
import adminRoutes from '../src/routes/admin';
import coordinatorRoutes from '../src/routes/coordinator';
import financeRoutes from '../src/routes/finance';
import studentRoutes from '../src/routes/student';
import superRoutes from '../src/routes/super';
import teacherRoutes from '../src/routes/teacher';
import { prisma } from '../src/utils/prisma';
import { createSchool, createUser, signIn, TestSchool } from './support/school';

type Session = Awaited<ReturnType<typeof signIn>>;
type Method = 'get' | 'post' | 'patch' | 'delete';

const portals: [name: string, router: Router, allowed: string[]][] = [
  ['super', superRoutes, ['super_admin']],
  ['admin', adminRoutes, ['school_admin']],
  ['coordinator', coordinatorRoutes, ['coordinator']],
  ['teacher', teacherRoutes, ['teacher', 'coordinator']],
  ['finance', financeRoutes, ['finance']],
  ['student', studentRoutes, ['student']],
];

/** Every address of a router, read from Express itself, so a route that is
 * added later is tested without anyone thinking of it. */
function routesOf(name: string, router: Router): { method: Method; path: string }[] {
  return router.stack.flatMap((layer) => {
    if (!layer.route) return [];
    const { path, stack } = layer.route as unknown as { path: string; stack: { method: Method }[] };
    const methods = [...new Set(stack.map((handler) => handler.method))];
    return methods.map((method) => ({ method, path: `/api/${name}${path.replace(/:\w+/g, 'no-such-id')}` }));
  });
}

let a: TestSchool;
const sessions: Record<string, Session> = {};

beforeAll(async () => {
  a = await createSchool('Access School');
  const superAdmin = await createUser('super_admin', null);
  const users = { super_admin: superAdmin, school_admin: a.admin, coordinator: a.coordinator, teacher: a.teacher, finance: a.finance, student: a.student };
  for (const [role, user] of Object.entries(users)) sessions[role] = await signIn(user);
});

const call = (method: Method, path: string, token?: string) => {
  const req = request(app)[method](path);
  return token ? req.set('Authorization', `Bearer ${token}`) : req;
};

describe.each(portals)('/api/%s', (name, router, allowed) => {
  const routes = routesOf(name, router);

  it('has routes to check', () => {
    expect(routes.length).toBeGreaterThan(5);
  });

  it('needs a valid sign-in everywhere', async () => {
    for (const { method, path } of routes) {
      const answers = [await call(method, path), await call(method, path, 'made-up-token')];
      expect([method, path, ...answers.map((r) => r.status)]).toEqual([method, path, 401, 401]);
    }
  });

  it('is closed to every other role', async () => {
    for (const role of Object.keys(sessions).filter((r) => !allowed.includes(r))) {
      for (const { method, path } of routes) {
        const res = await call(method, path, sessions[role].token);
        expect([role, method, path, res.status]).toEqual([role, method, path, 403]);
      }
    }
  });

  it('answers its own role without a server error, even for an unknown id or an empty form', async () => {
    for (const role of allowed) {
      for (const { method, path } of routes.filter((r) => !r.path.includes('/backup'))) {
        const res = await call(method, path, sessions[role].token);
        expect([role, method, path, res.status < 500]).toEqual([role, method, path, true]);
        expect(res.body).toHaveProperty('success');
      }
    }
  });
});

describe('switched-off features', () => {
  it('are closed on the API too', async () => {
    const b = await createSchool('School without extras');
    await prisma.school.update({
      where: { id: b.school.id },
      data: { featureFinance: false, featureAttendance: false, featureTimetable: false },
    });
    const [finance, teacher, student] = [await signIn(b.finance), await signIn(b.teacher), await signIn(b.student)];
    await finance.get('/api/finance/stats').expect(403);
    await teacher.get(`/api/teacher/attendance/report/${b.math.id}`).expect(403);
    await student.get('/api/student/fees').expect(403);
    await student.get('/api/student/timetable').expect(403);
    await student.get('/api/student/grades').expect(200);
  });
});

describe('unusual requests', () => {
  it('get a JSON answer', async () => {
    const missing = await request(app).get('/api/nothing-here');
    expect([missing.status, missing.body.success]).toEqual([404, false]);
    const broken = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{broken');
    expect([broken.status, broken.body.success]).toEqual([400, false]);
  });
});
