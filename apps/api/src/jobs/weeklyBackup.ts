import { schedulePkt } from './schedule';
import { prisma } from '../utils/prisma';
import { runBackup } from '../utils/backup';

export function startWeeklyBackup(): void {
  // Every Sunday at 00:00 PKT: a real backup file (see utils/backup.ts).
  schedulePkt('0 0 * * 0', async () => {
    try {
      const owner = await prisma.user.findFirst({ where: { role: 'super_admin', isActive: true }, select: { id: true } });
      if (!owner) return;
      await runBackup({ userId: owner.id, label: 'Automatic (weekly schedule)' });
    } catch (err) {
      console.error('weeklyBackup job failed:', err);
    }
  });
}
