import cron from 'node-cron';
import { SCHOOL_TIMEZONE } from '../utils/time';

/**
 * Every cron job goes through this so schedules are read in Pakistan time.
 * Plain cron.schedule uses the server's clock (UTC on Railway), which ran
 * every job 5 hours off: "18:00" fired at 23:00 PKT.
 */
export function schedulePkt(expression: string, task: () => void | Promise<void>): void {
  cron.schedule(expression, task, { timezone: SCHOOL_TIMEZONE });
}
