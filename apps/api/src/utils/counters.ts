import crypto from 'crypto';
import { prisma } from './prisma';

/**
 * Counts kept in the database, because on Vercel several copies of the API can
 * run at once and each has its own memory. Used where a count protects an
 * account or must happen only once.
 */
export interface Count {
  hits: number;
  resetAt: Date;
}

// Keys hold an email or IP address, which don't need to be readable here.
const idOf = (key: string) => crypto.createHash('sha256').update(key).digest('hex');

/** Adds one and returns the new count. One statement, so two requests at the
 * same moment can never both read the old number. */
export async function countUp(key: string, windowMs: number): Promise<Count> {
  const now = new Date();
  const resetAt = new Date(now.getTime() + windowMs);
  const [row] = await prisma.$queryRaw<Count[]>`
    INSERT INTO "Counter" ("id", "hits", "resetAt") VALUES (${idOf(key)}, 1, ${resetAt})
    ON CONFLICT ("id") DO UPDATE SET
      "hits" = CASE WHEN "Counter"."resetAt" <= ${now} THEN 1 ELSE "Counter"."hits" + 1 END,
      "resetAt" = CASE WHEN "Counter"."resetAt" <= ${now} THEN ${resetAt} ELSE "Counter"."resetAt" END
    RETURNING "hits", "resetAt"`;
  return row;
}

export async function countDown(key: string): Promise<void> {
  await prisma.counter.updateMany({ where: { id: idOf(key), hits: { gt: 0 } }, data: { hits: { decrement: 1 } } });
}

export async function clearCount(key: string): Promise<void> {
  await prisma.counter.deleteMany({ where: { id: idOf(key) } });
}

export async function removeOldCounts(): Promise<void> {
  await prisma.counter.deleteMany({ where: { resetAt: { lt: new Date() } } });
}
