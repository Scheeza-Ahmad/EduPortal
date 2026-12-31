/**
 * Restores an EduPortal backup file (eduportal-backup-*.json.gz) into an
 * EMPTY database that already has the app's tables.
 *
 *   1. Point DATABASE_URL at the target database (a new Supabase project,
 *      or a local one to check the file first).
 *   2. Create the tables:   npx prisma migrate deploy
 *   3. Restore:             npx ts-node scripts/restore-backup.ts <file.json.gz> --yes
 *
 * It refuses to write into a database that already has data, and does the
 * whole restore in one transaction (all or nothing).
 */
import fs from 'fs';
import zlib from 'zlib';
import { PrismaClient } from '@prisma/client';

async function main(): Promise<void> {
  const [file, flag] = process.argv.slice(2);
  if (!file || flag !== '--yes') {
    console.error('Usage: npx ts-node scripts/restore-backup.ts <backup.json.gz> --yes');
    process.exit(1);
  }
  const raw = zlib.gunzipSync(fs.readFileSync(file)).toString('utf8');
  const backup = JSON.parse(raw) as {
    format: string;
    createdAt: string;
    counts: Record<string, number>;
    tables: Record<string, unknown[]>;
  };
  if (backup.format !== 'eduportal-backup') throw new Error('Not an EduPortal backup file');

  const prisma = new PrismaClient();
  try {
    const existing = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`;
    const present = new Set(existing.map((t) => t.table_name));
    const missing = Object.keys(backup.tables).filter((t) => !present.has(t));
    if (missing.length) throw new Error(`Target is missing tables: ${missing.join(', ')}. Run "npx prisma migrate deploy" first.`);

    for (const table of Object.keys(backup.tables)) {
      const [{ n }] = await prisma.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "${table}"`);
      if (n > 0) throw new Error(`Target is not empty ("${table}" has ${n} rows). Restore only into an empty database.`);
    }

    await prisma.$transaction(
      async (tx) => {
        // Foreign keys are checked by triggers; replica mode skips them so
        // tables can be filled in any order. The data came from a
        // consistent database, so the references are already valid.
        await tx.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`);
        for (const [table, rows] of Object.entries(backup.tables)) {
          if (rows.length === 0) continue;
          await tx.$executeRawUnsafe(
            `INSERT INTO "${table}" SELECT * FROM json_populate_recordset(NULL::"${table}", $1::json)`,
            JSON.stringify(rows)
          );
        }
      },
      { timeout: 10 * 60 * 1000 }
    );

    let ok = true;
    for (const [table, expected] of Object.entries(backup.counts)) {
      const [{ n }] = await prisma.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "${table}"`);
      if (n !== expected) {
        ok = false;
        console.error(`Row count mismatch in ${table}: ${n} restored, ${expected} in backup`);
      }
    }
    const total = Object.values(backup.counts).reduce((a, b) => a + b, 0);
    console.log(ok ? `Restored ${total} rows from backup of ${backup.createdAt}.` : 'Restore finished with mismatches (see above).');
    if (!ok) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Restore failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
