/**
 * Lets the Supabase database call the site every hour, so the reminders,
 * backup and reports run although nothing on Vercel is always on.
 * Run again after the site's address or CRON_SECRET has changed.
 *
 *   npx ts-node scripts/schedule-jobs.ts https://<site>
 *
 * Needs MIGRATE_DATABASE_URL (Supabase, port 5432) and CRON_SECRET.
 */
import { PrismaClient } from '@prisma/client';

const JOB = 'eduportal-hourly-jobs';
const SECRET = 'eduportal_cron_secret';

async function main(): Promise<void> {
  const site = new URL(process.argv[2] ?? '');
  const { MIGRATE_DATABASE_URL: url, CRON_SECRET: secret } = process.env;
  if (site.protocol !== 'https:') throw new Error('Give the address of the site, starting with https://');
  if (!url || !secret) throw new Error('MIGRATE_DATABASE_URL and CRON_SECRET must be set.');

  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    await prisma.$executeRaw`CREATE EXTENSION IF NOT EXISTS pg_cron`;
    await prisma.$executeRaw`CREATE EXTENSION IF NOT EXISTS pg_net`;

    // The secret is kept encrypted, and not in the schedule itself.
    const [known] = await prisma.$queryRaw<{ id: string }[]>`SELECT id::text FROM vault.secrets WHERE name = ${SECRET}`;
    if (known) await prisma.$queryRaw`SELECT vault.update_secret(${known.id}::uuid, ${secret})::text`;
    else await prisma.$queryRaw`SELECT vault.create_secret(${secret}, ${SECRET})::text`;

    // One minute past, so it is surely the new hour on both sides.
    const command = `
      SELECT net.http_post(
        url := '${site.origin}/api/jobs/run',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = '${SECRET}')
        ),
        timeout_milliseconds := 30000
      )`;
    await prisma.$queryRaw`SELECT cron.schedule(${JOB}, '1 * * * *', ${command})::text`;
    console.log(`The database now calls ${site.origin}/api/jobs/run every hour.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
