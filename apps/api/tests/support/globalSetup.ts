import { startTestDatabase, testEnvironment, TestDatabase } from './database';

declare global {
   
  var __testDatabase: TestDatabase | undefined;
}

export default async function globalSetup(): Promise<void> {
  const database = await startTestDatabase();
  globalThis.__testDatabase = database;
  // The test files run in child processes, which inherit these.
  Object.assign(process.env, testEnvironment(`${database.url}?connection_limit=5`), {
    RESEND_API_KEY: 'fake', // tests/__mocks__/resend.ts takes the emails
  });
}
