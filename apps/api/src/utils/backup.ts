import zlib from 'zlib';
import { prisma } from './prisma';
import { auditLog } from './audit';
import { sendEmail } from './mailer';
import { emailBadge, emailLayout, emailSection, emailStat, safeHtml } from './emailTemplate';
import { BACKUP_FOLDER, isCloudinaryConfigured, privateDownloadUrl, privateRawSize, uploadPrivateRaw } from './cloudinary';

/**
 * A real database backup: every table of the app, exported as JSON
 * (exact values as Postgres stores them), gzipped, and stored in Cloudinary
 * as a private file. The old "backup" only emailed row counts — there was
 * never a file to restore from.
 *
 * Restore: see README → "Backup & restore" (scripts/restore-backup.ts).
 */

export const BACKUP_FORMAT = 'eduportal-backup';
const EMAIL_LINK_DAYS = 7;

export interface BackupFile {
  fileName: string;
  gz: Buffer;
  rawBytes: number;
  counts: Record<string, number>;
  createdAt: Date;
}

/** Builds the backup file in memory (no upload). */
export async function buildBackupFile(now: Date = new Date()): Promise<BackupFile> {
  const tables = await prisma.$queryRaw<{ table_name: string }[]>`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name NOT IN ('_prisma_migrations', 'Counter')
    ORDER BY table_name`;

  const counts: Record<string, number> = {};
  const parts: string[] = [];
  for (const { table_name: table } of tables) {
    const quoted = `"${table.replace(/"/g, '""')}"`;
    const [row] = await prisma.$queryRawUnsafe<{ n: number; data: string }[]>(
      `SELECT count(*)::int AS n, coalesce(json_agg(t), '[]'::json)::text AS data FROM ${quoted} t`
    );
    counts[table] = row.n;
    parts.push(`${JSON.stringify(table)}:${row.data}`);
  }

  const json =
    `{"format":${JSON.stringify(BACKUP_FORMAT)},"version":1,` +
    `"createdAt":${JSON.stringify(now.toISOString())},` +
    `"counts":${JSON.stringify(counts)},"tables":{${parts.join(',')}}}`;
  const raw = Buffer.from(json, 'utf8');
  const stamp = now.toISOString().slice(0, 19).replace(/:/g, '-');
  return { fileName: `eduportal-backup-${stamp}.json.gz`, gz: zlib.gzipSync(raw, { level: 9 }), rawBytes: raw.length, counts, createdAt: now };
}

export interface BackupResult {
  fileName: string;
  publicId: string;
  bytes: number;
  rawBytes: number;
  totalRows: number;
  counts: Record<string, number>;
  downloadUrl: string;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

/**
 * Builds the file, uploads it, then asks Cloudinary whether it is really
 * there with the right size. Only then is it reported as a success (audit
 * log + email with size and a download link). Any failure is logged and
 * emailed as a failure, and rethrown.
 */
export async function runBackup(trigger: { userId: string; label: string; ip?: string }): Promise<BackupResult> {
  const recipients = await prisma.user.findMany({
    where: { role: 'super_admin', isActive: true },
    select: { email: true },
  });
  const notify = (subject: string, title: string, bodyHtml: string) =>
    Promise.all(
      recipients.map((r) =>
        sendEmail({ to: r.email, subject, html: emailLayout({ title, bodyHtml }) }).catch((err) =>
          console.warn('[backup] Email failed', err)
        )
      )
    );

  try {
    if (!isCloudinaryConfigured()) {
      throw new Error('Cloudinary is not configured on the server, so there is nowhere to store the backup.');
    }
    const file = await buildBackupFile();
    const publicId = `${BACKUP_FOLDER}/${file.fileName}`;
    const uploaded = await uploadPrivateRaw(file.gz, publicId);
    const stored = await privateRawSize(uploaded.publicId);
    if (stored !== file.gz.length) {
      throw new Error(`Uploaded file check failed: Cloudinary has ${stored} bytes, expected ${file.gz.length}.`);
    }

    const totalRows = Object.values(file.counts).reduce((a, b) => a + b, 0);
    const result: BackupResult = {
      fileName: file.fileName,
      publicId: uploaded.publicId,
      bytes: stored,
      rawBytes: file.rawBytes,
      totalRows,
      counts: file.counts,
      downloadUrl: privateDownloadUrl(uploaded.publicId, 60 * 60),
    };

    await auditLog({
      userId: trigger.userId,
      action: 'BACKUP',
      targetTable: 'Backup',
      meta: { fileName: file.fileName, publicId: uploaded.publicId, bytes: stored, totalRows, trigger: trigger.label },
      ip: trigger.ip,
    });

    const top = Object.entries(file.counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([t, n]) => emailStat(t, n))
      .join('');
    const emailLink = privateDownloadUrl(uploaded.publicId, EMAIL_LINK_DAYS * 24 * 60 * 60);
    await notify(
      `EduPortal backup saved — ${file.fileName}`,
      'Backup saved',
      `${emailStat('Status', emailBadge('Backup saved and verified', '#0ca30c'))}
       ${emailStat('Triggered by', trigger.label)}
       ${emailStat('File', file.fileName)}
       ${emailStat('Size', `${formatBytes(stored)} (${formatBytes(file.rawBytes)} uncompressed)`)}
       ${emailStat('Rows', totalRows)}
       ${emailSection('Largest tables', top)}
       ${emailStat(
         'Download',
         safeHtml(`<a href="${emailLink.replace(/"/g, '&quot;')}" style="color:#2a78d6;">Download the backup</a> (link works for ${EMAIL_LINK_DAYS} days)`)
       )}`
    );
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[backup] Failed:', message);
    await auditLog({
      userId: trigger.userId,
      action: 'BACKUP_FAILED',
      targetTable: 'Backup',
      meta: { error: message.slice(0, 500), trigger: trigger.label },
      ip: trigger.ip,
    }).catch(() => {});
    await notify(
      'EduPortal backup FAILED',
      'Backup failed',
      `${emailStat('Status', emailBadge('Backup failed — no file was saved', '#d03b3b'))}
       ${emailStat('Triggered by', trigger.label)}
       ${emailStat('Error', message)}`
    );
    throw err;
  }
}
