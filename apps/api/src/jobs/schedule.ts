import cron from 'node-cron';
import { SCHOOL_TIMEZONE } from '../utils/time';

type Task = () => void | Promise<void>;
const scheduled: { expression: string; task: Task }[] = [];

/** Every job goes through this, so all schedules are read in Pakistan time
 * and not by the server's own clock (UTC). */
export function schedulePkt(expression: string, task: Task): void {
  scheduled.push({ expression, task });
}

/** For a server that is always on: each job runs by itself at its time. */
export function startClock(): void {
  for (const { expression, task } of scheduled) cron.schedule(expression, task, { timezone: SCHOOL_TIMEZONE });
}

const pktParts = new Intl.DateTimeFormat('en-US', {
  timeZone: SCHOOL_TIMEZONE,
  hour: 'numeric',
  hourCycle: 'h23',
  day: 'numeric',
  month: 'numeric',
  weekday: 'short',
});
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** One field of a schedule: "*", "5" or "*" + "/6". */
function matches(field: string, value: number): boolean {
  if (field === '*') return true;
  if (field.startsWith('*/')) return value % Number(field.slice(2)) === 0;
  return Number(field) === value;
}

/** Is this schedule due in the hour that `at` falls in? Every job starts on
 * the hour, so the minute is not looked at. */
export function isDueInHour(expression: string, at: Date): boolean {
  const [, hour, day, month, weekday] = expression.split(' ');
  const parts = Object.fromEntries(pktParts.formatToParts(at).map((p) => [p.type, p.value]));
  return (
    matches(hour, Number(parts.hour)) &&
    matches(day, Number(parts.day)) &&
    matches(month, Number(parts.month)) &&
    matches(weekday, WEEKDAYS.indexOf(parts.weekday))
  );
}

/** One after the other: together they would use up the database connections. */
export async function runDue(at: Date): Promise<number> {
  const due = scheduled.filter(({ expression }) => isDueInHour(expression, at));
  for (const { expression, task } of due) {
    try {
      await task();
    } catch (err) {
      console.error(`[jobs] A job with schedule "${expression}" failed:`, err);
    }
  }
  return due.length;
}
