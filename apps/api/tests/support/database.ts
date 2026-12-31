import { execFileSync } from 'child_process';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';

const API_ROOT = path.resolve(__dirname, '../..');
const DATABASE_DIR = path.join(os.tmpdir(), 'eduportal-test-db-');

export interface TestDatabase {
  url: string;
  stop: () => Promise<void>;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

/** Tests write and change data, so they only ever run on this computer. */
function assertLocal(url: string): void {
  const { hostname } = new URL(url);
  if (!['localhost', '127.0.0.1'].includes(hostname)) {
    throw new Error(`TEST_DATABASE_URL points at "${hostname}". Tests only run against a local database.`);
  }
}

function isRunning(databaseDir: string): boolean {
  try {
    const [pid] = fs.readFileSync(path.join(databaseDir, 'postmaster.pid'), 'utf8').split('\n');
    process.kill(Number(pid), 0); // signal 0 only asks whether the process exists
    return true;
  } catch {
    return false;
  }
}

/** Windows ends the server of the browser tests without letting it tidy up. */
function removeOldDatabases(): void {
  const anHourAgo = Date.now() - 60 * 60 * 1000;
  for (const name of fs.readdirSync(os.tmpdir())) {
    const dir = path.join(os.tmpdir(), name);
    if (dir.startsWith(DATABASE_DIR) && fs.statSync(dir).mtimeMs < anHourAgo && !isRunning(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
}

async function startPostgres(): Promise<TestDatabase> {
  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  removeOldDatabases();
  const databaseDir = fs.mkdtempSync(DATABASE_DIR);
  const port = await freePort();
  const postgres = new EmbeddedPostgres({
    databaseDir,
    port,
    user: 'postgres',
    password: 'postgres',
    persistent: false, // the folder is deleted on stop
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: () => undefined,
  });
  await postgres.initialise();
  await postgres.start();
  return {
    url: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`,
    stop: () => postgres.stop(),
  };
}

/**
 * An empty database with the app's tables, made by the real migrations.
 * Uses TEST_DATABASE_URL when it is set (GitHub Actions), and otherwise starts
 * a temporary PostgreSQL. DATABASE_URL and apps/api/.env are never used.
 */
export async function startTestDatabase(): Promise<TestDatabase> {
  const given = process.env.TEST_DATABASE_URL;
  if (given) assertLocal(given);
  const database = given ? { url: given, stop: async () => undefined } : await startPostgres();

  try {
    execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], {
      cwd: API_ROOT,
      env: { ...process.env, DATABASE_URL: database.url, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
  } catch (err) {
    await database.stop();
    throw err;
  }
  return database;
}

/**
 * Settings for a test server. The keys of outside services are set to empty
 * rather than left out: dotenv and Prisma fill in whatever is missing from
 * apps/api/.env, and a test must not send email or upload files.
 */
export function testEnvironment(databaseUrl: string): Record<string, string> {
  return {
    NODE_ENV: 'test',
    DATABASE_URL: databaseUrl,
    JWT_ACCESS_SECRET: 'test-access-secret',
    JWT_REFRESH_SECRET: 'test-refresh-secret',
    JWT_ACCESS_EXPIRES: '15m',
    JWT_REFRESH_EXPIRES: '7d',
    FRONTEND_URL: 'http://localhost:3000',
    COOKIE_SAMESITE: '',
    TRUST_PROXY: '',
    CLOUDINARY_CLOUD_NAME: '',
    CLOUDINARY_API_KEY: '',
    CLOUDINARY_API_SECRET: '',
    RESEND_API_KEY: '',
    EMAIL_FROM: '',
  };
}
