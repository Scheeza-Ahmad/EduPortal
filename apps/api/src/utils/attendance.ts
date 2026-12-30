import { AttendanceStatus } from '@prisma/client';

/** The student was in school: a late arrival or a half day is not an absence. */
export const ATTENDED_STATUSES: AttendanceStatus[] = ['present', 'late', 'half_day'];

export function didAttend(status: AttendanceStatus): boolean {
  return ATTENDED_STATUSES.includes(status);
}
