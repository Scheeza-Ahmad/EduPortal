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

/**
 * An ISO timestamp from the API in the form a `<input type="datetime-local">`
 * expects ("YYYY-MM-DDTHH:mm"), in the browser's local time. Slicing the ISO
 * string shows the UTC time as if it were local, so every edit-and-save
 * moved the due date 5 hours earlier.
 */
export function toDateTimeLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

const dayFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: SCHOOL_TIMEZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** "3 Jan 2027" in Pakistan time. */
export function formatDay(iso: string): string {
  return dayFormatter.format(new Date(iso));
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

/** "3 Jan 2027, 5:30 pm" in Pakistan time. */
export function formatDateTime(iso: string): string {
  return dateTimeFormatter.format(new Date(iso));
}
