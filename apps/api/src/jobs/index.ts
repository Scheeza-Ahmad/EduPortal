import { startWeeklyBackup } from './weeklyBackup';
import { startMonthlyReport } from './monthlyReport';
import { startStorageWarning } from './storageWarning';
import { startDueDateLock } from './dueDateLock';
import { startUngradedReminder } from './ungradedReminder';
import { startPerformanceSnapshot } from './performanceSnapshot';
import { startDueDateReminder } from './dueDateReminder';
import { startWeeklyDigest } from './weeklyDigest';
import { startWeeklyPlatformSummary } from './weeklyPlatformSummary';
import { startInactiveTeacherAlert } from './inactiveTeacherAlert';
import { startSchoolHealthScore } from './schoolHealthScore';
import { startSystemHealthCheck } from './systemHealthCheck';
import { startInactiveSchoolAlert } from './inactiveSchoolAlert';
import { startReportSubmissionReminder } from './reportSubmissionReminder';
import { startCoordinatorWeeklyAlert } from './coordinatorWeeklyAlert';
import { startWingPerformanceEmail } from './wingPerformanceEmail';
import { startAttendanceReminder } from './attendanceReminder';
import { registerJob } from './registry';
import { runDue, startClock } from './schedule';
import { countUp, removeOldCounts } from '../utils/counters';

// suspiciousLogin and welcomeEmail are NOT cron jobs — they're called
// directly from controllers (auth.controller.ts and the various
// admin/super create-account endpoints), so they have no start*() here.

let loaded = false;

function loadJobs(): void {
  if (loaded) return;
  loaded = true;
  const jobs: [string, () => void][] = [
    ['weeklyBackup', startWeeklyBackup],
    ['monthlyReport', startMonthlyReport],
    ['storageWarning', startStorageWarning],
    ['dueDateLock', startDueDateLock],
    ['ungradedReminder', startUngradedReminder],
    ['performanceSnapshot', startPerformanceSnapshot],
    ['dueDateReminder', startDueDateReminder],
    ['weeklyDigest', startWeeklyDigest],
    ['weeklyPlatformSummary', startWeeklyPlatformSummary],
    ['inactiveTeacherAlert', startInactiveTeacherAlert],
    ['schoolHealthScore', startSchoolHealthScore],
    ['systemHealthCheck', startSystemHealthCheck],
    ['inactiveSchoolAlert', startInactiveSchoolAlert],
    ['reportSubmissionReminder', startReportSubmissionReminder],
    ['coordinatorWeeklyAlert', startCoordinatorWeeklyAlert],
    ['wingPerformanceEmail', startWingPerformanceEmail],
    ['attendanceReminder', startAttendanceReminder],
  ];

  for (const [name, start] of jobs) {
    start();
    registerJob(name);
  }

}

/** For a server that is always on (`npm run dev`, or any normal host). */
export function startJobs(): void {
  loadJobs();
  startClock();
  console.log('Cron jobs started');
}

const HOUR_MS = 60 * 60 * 1000;

/**
 * For Vercel, where nothing runs between requests: the database calls
 * /api/jobs/run every hour (docs/DEPLOYMENT.md). A second call in the same
 * hour does nothing, so nobody gets the same email twice.
 */
export async function runHourlyJobs(at = new Date()): Promise<void> {
  const hour = Math.floor(at.getTime() / HOUR_MS);
  const { hits } = await countUp(`jobs|${hour}`, 2 * HOUR_MS);
  if (hits > 1) return;

  loadJobs();
  const count = await runDue(at);
  await removeOldCounts();
  console.log(`[jobs] ${count} job(s) done`);
}
