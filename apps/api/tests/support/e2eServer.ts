/**
 * The built website with the API inside it, for the browser tests (apps/e2e):
 * on a temporary database with the seeded super admin and one school.
 * Playwright starts and stops it.
 */
import { execFileSync, spawn } from 'child_process';
import path from 'path';
import { startTestDatabase, testEnvironment } from './database';

const API_ROOT = path.resolve(__dirname, '../..');
const WEB_ROOT = path.resolve(API_ROOT, '../web');

async function main(): Promise<void> {
  const database = await startTestDatabase();
  const env = {
    ...testEnvironment(database.url),
    PORT: process.env.PORT as string,
    FRONTEND_URL: process.env.FRONTEND_URL as string,
    SUPER_ADMIN_EMAIL: 'super@e2e.test',
    SUPER_ADMIN_PASSWORD: 'Passw0rd!',
  };
  Object.assign(process.env, env);

  execFileSync(process.execPath, ['-r', 'ts-node/register/transpile-only', 'prisma/seed.ts'], { cwd: API_ROOT, stdio: 'inherit' });

  // Loaded only now: they read the settings above when they are loaded.
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createSchool } = require('./school') as typeof import('./school');
  const { prisma } = require('../../src/utils/prisma') as typeof import('../../src/utils/prisma');
  /* eslint-enable @typescript-eslint/no-require-imports */

  const { admin, teacher, coordinator, finance, student } = await createSchool('Al Noor Public School');
  const users = { admin, teacher, coordinator, finance, student };
  for (const [name, user] of Object.entries(users)) {
    await prisma.user.update({ where: { id: user.id }, data: { email: `${name}@e2e.test` } });
  }

  await prisma.$disconnect();

  const next = require.resolve('next/dist/bin/next', { paths: [WEB_ROOT] });
  const site = spawn(process.execPath, [next, 'start', '-p', env.PORT], {
    cwd: WEB_ROOT,
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'production' },
  });

  const stop = () => {
    site.kill();
    void database.stop().finally(() => process.exit(0));
  };
  site.on('exit', stop);
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
