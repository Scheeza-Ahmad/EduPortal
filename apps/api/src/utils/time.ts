import { z } from 'zod';

/**
 * The school runs on Pakistan time (UTC+5, no daylight saving), but the
 * server (Railway) runs on UTC — "today" computed with plain `new Date()` +
 * `setHours(0,0,0,0)` is UTC's today, 5 hours off. Everything that means "a
 * school day" goes through these helpers instead.
 *
 * Storage convention for date-only fields (Attendance.date, leave dates):
 * the calendar day is stored as UTC midnight of that day, e.g. 5 Dec →
 * 2026-12-05T00:00:00Z. That instant always falls inside the PKT day
 * [prev day 19:00Z, same day 19:00Z), so the PKT-midnight boundaries below
 * work for range queries on both date-only fields and real timestamps.
 */
export const SCHOOL_TIMEZONE = 'Asia/Karachi';
const PKT_OFFSET = '+05:00';
const DAY_MS = 24 * 60 * 60 * 1000;

const dateKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: SCHOOL_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const weekdayFormatter = new Intl.DateTimeFormat('en-US', { timeZone: SCHOOL_TIMEZONE, weekday: 'long' });

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** "YYYY-MM-DD" of the given instant, in Pakistan time. */
export function pktDateKey(at: Date = new Date()): string {
  return dateKeyFormatter.format(at);
}

/** The stored value for a date-only field: UTC midnight of that calendar day. */
export function dateOnly(key: string): Date {
  return new Date(`${key}T00:00:00.000Z`);
}

/** Today's calendar day (PKT), in the date-only storage form. */
export function pktToday(): Date {
  return dateOnly(pktDateKey());
}

/** The instant the PKT day containing `at` starts (00:00 PKT = 19:00Z the day before). */
export function pktDayStart(at: Date = new Date()): Date {
  return new Date(`${pktDateKey(at)}T00:00:00${PKT_OFFSET}`);
}

export function addDays(at: Date, days: number): Date {
  return new Date(at.getTime() + days * DAY_MS); // safe: PKT has no DST
}

/** Start (00:00 PKT) of the month containing `at`, shifted by `monthOffset` months. */
export function pktMonthStart(at: Date = new Date(), monthOffset = 0): Date {
  const [y, m] = pktDateKey(at).split('-').map(Number);
  const total = y * 12 + (m - 1) + monthOffset;
  const year = Math.floor(total / 12);
  const month = String((total % 12) + 1).padStart(2, '0');
  return new Date(`${year}-${month}-01T00:00:00${PKT_OFFSET}`);
}

const dayLabelFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: SCHOOL_TIMEZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const timeLabelFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: SCHOOL_TIMEZONE,
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

/** "3 Jan 2027" in Pakistan time. */
export function dayLabel(at: Date): string {
  return dayLabelFormatter.format(at);
}

/** "3 Jan 2027, 5:30 pm" in Pakistan time. */
export function dateTimeLabel(at: Date): string {
  return `${dayLabel(at)}, ${timeLabelFormatter.format(at)}`;
}

const monthLabelFormatter = new Intl.DateTimeFormat('en-GB', { timeZone: SCHOOL_TIMEZONE, month: 'long', year: 'numeric' });

/** "January 2027" for a "YYYY-MM" month, or for the PKT month of an instant. */
export function monthLabel(month: string | Date = new Date()): string {
  return monthLabelFormatter.format(typeof month === 'string' ? new Date(`${month}-01T00:00:00${PKT_OFFSET}`) : month);
}

/** "3 Jan 2027", or "3 Jan 2027 to 5 Jan 2027" when the days differ (PKT). */
export function dayRangeLabel(from: Date, to: Date): string {
  const [a, b] = [dayLabelFormatter.format(from), dayLabelFormatter.format(to)];
  return a === b ? a : `${a} to ${b}`;
}

/** Zod: a month as "YYYY-MM". */
export const monthKey = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, { message: 'Invalid month' });

export const MONTH_ERROR = 'Enter the month as YYYY-MM, for example 2026-09.';

/** The month containing `at` in PKT, as "YYYY-MM". */
export function pktMonthKey(at: Date = new Date()): string {
  return pktDateKey(at).slice(0, 7);
}

/** First moment (PKT) of a "YYYY-MM" month, and of the month after it. */
export function pktMonthRange(key: string): { start: Date; end: Date } {
  const start = new Date(`${key}-01T00:00:00${PKT_OFFSET}`);
  return { start, end: pktMonthStart(start, 1) };
}

/** Lowercase weekday name in PKT: "monday" … "sunday". */
export function pktWeekday(at: Date = new Date()): string {
  return weekdayFormatter.format(at).toLowerCase();
}

const DAY_ORDER = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** 0 = Sunday … 6 = Saturday in PKT, as stored in TimetableSlot.dayOfWeek. */
export function pktDayOfWeek(at: Date = new Date()): number {
  return DAY_ORDER.indexOf(pktWeekday(at));
}

/** Start (00:00 PKT) of the Monday of the week containing `at`. */
export function pktWeekStart(at: Date = new Date()): Date {
  const order = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
  return addDays(pktDayStart(at), -order.indexOf(pktWeekday(at)));
}

/**
 * Turns what a client sent for a date-only field into the stored form.
 * "YYYY-MM-DD" is taken as that calendar day; a full timestamp is mapped to
 * its PKT calendar day. Returns null for anything that isn't a date.
 */
export function parseDateOnly(input: string): Date | null {
  if (DATE_KEY.test(input)) {
    const d = dateOnly(input);
    // Rejects impossible days like 2026-02-31 (Date would roll them over).
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(input) ? d : null;
  }
  const parsed = new Date(input);
  return Number.isNaN(parsed.getTime()) ? null : dateOnly(pktDateKey(parsed));
}

/** Zod: a string that parses as a real date (date-only or full timestamp). */
export const dateString = z
  .string()
  .min(1)
  .refine((s) => (DATE_KEY.test(s) ? parseDateOnly(s) !== null : !Number.isNaN(new Date(s).getTime())), {
    message: 'Invalid date',
  });
