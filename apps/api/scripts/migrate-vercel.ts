// Runs while Vercel builds the site: brings the real database up to date
// before the new version goes live. A preview build must not touch it.
import { execFileSync } from 'child_process';

if (process.env.VERCEL_ENV !== 'production') {
  console.log('Not a production build: the database is left alone.');
} else {
  const url = process.env.MIGRATE_DATABASE_URL;
  if (!url) throw new Error('MIGRATE_DATABASE_URL is not set (the Supabase address with port 5432).');
  execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: url },
  });
}
