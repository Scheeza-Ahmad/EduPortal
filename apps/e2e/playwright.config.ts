import { defineConfig, devices } from '@playwright/test';

// Not the ports of `npm run dev`, so these tests can never reach an API that
// uses the real database.
const API_PORT = 4100;
const WEB_PORT = 3100;
const API_URL = `http://localhost:${API_PORT}`;
const WEB_URL = `http://localhost:${WEB_PORT}`;

export default defineConfig({
  testDir: './tests',
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 3,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
    timezoneId: 'Asia/Karachi',
    ...devices['Desktop Chrome'],
    // Windows always has Edge, so nothing needs to be downloaded there.
    channel: process.platform === 'win32' ? 'msedge' : undefined,
  },
  webServer: [
    {
      command: 'node -r ts-node/register/transpile-only tests/support/e2eServer.ts',
      cwd: '../api',
      env: { PORT: String(API_PORT), FRONTEND_URL: WEB_URL },
      url: `${API_URL}/health`,
      timeout: 120_000,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    },
    {
      command: `npx next build && npx next start -p ${WEB_PORT}`,
      cwd: '../web',
      env: { NEXT_PUBLIC_API_URL: API_URL, NEXT_DIST_DIR: '.next-e2e' },
      url: `${WEB_URL}/login`,
      timeout: 600_000,
    },
  ],
});
