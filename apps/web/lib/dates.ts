/**
 * Date helpers for the web app. The school runs on Pakistan time; the API
 * stores instants in UTC and date-only fields as "YYYY-MM-DD".
 */
export const SCHOOL_TIMEZONE = 'Asia/Karachi';

const dateKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: SCHOOL_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Today's date in Pakistan as "YYYY-MM-DD". `toISOString()` gives UTC's
 * date instead, which is still yesterday between 00:00 and 05:00 PKT. */
export function pktTodayKey(at: Date = new Date()): string {
  return dateKeyFormatter.format(at);
}

/** The current month in Pakistan as "YYYY-MM", or the month of `at`. */
export function pktMonthKey(at: Date = new Date()): string {
  return pktTodayKey(at).slice(0, 7);
}

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000; // no daylight saving

/** An ISO timestamp as Pakistan time for an `<input type="datetime-local">`
 * ("YYYY-MM-DDTHH:mm"). */
export function toDateTimeLocal(iso: string): string {
  const at = new Date(iso).getTime();
  return Number.isNaN(at) ? '' : new Date(at + PKT_OFFSET_MS).toISOString().slice(0, 16);
}

/** What was typed into such an input, as the ISO timestamp to send. The time
 * means Pakistan time, whatever the clock of this computer is set to. */
export function fromDateTimeLocal(value: string): string {
  return new Date(`${value}:00+05:00`).toISOString();
}

const dayFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: SCHOOL_TIMEZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** "3 Jan 2027" in Pakistan time, or a dash when there is no date. */
export function formatDay(iso: string | null | undefined): string {
  return iso ? dayFormatter.format(new Date(iso)) : '—';
}

/** One day, or "3 Jan 2027 – 5 Jan 2027". */
export function formatDayRange(from: string, to: string): string {
  const [a, b] = [formatDay(from), formatDay(to)];
  return a === b ? a : `${a} – ${b}`;
}

const dateTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: SCHOOL_TIMEZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

/** "3 Jan 2027, 5:30 pm" in Pakistan time, or a dash when there is no date. */
export function formatDateTime(iso: string | null | undefined): string {
  return iso ? dateTimeFormatter.format(new Date(iso)) : '—';
}

const weekdayFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: SCHOOL_TIMEZONE,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

/** "Wednesday, 30 December" in Pakistan time; today unless given a date. */
export function formatWeekday(at: Date | string = new Date()): string {
  return weekdayFormatter.format(new Date(at)).replace(/^(\w+) /, '$1, ');
}

const monthFormatter = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' });

/** "December 2026" for a "YYYY-MM" month. */
export function formatMonth(key: string): string {
  return /^\d{4}-\d{2}$/.test(key) ? monthFormatter.format(new Date(`${key}-01T00:00:00Z`)) : key;
}

/** Whole days from today to `iso` in Pakistan: 0 today, 1 tomorrow, -1 yesterday. */
export function daysFromToday(iso: string): number {
  const day = (at: Date) => Date.parse(`${pktTodayKey(at)}T00:00:00Z`);
  return Math.round((day(new Date(iso)) - day(new Date())) / 86_400_000);
}

/** "today", "tomorrow", "in 3 days", "2 days ago". */
export function formatRelativeDay(iso: string): string {
  const days = daysFromToday(iso);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}
