import { z } from 'zod';

/**
 * Every email the API accepts goes through this: trimmed and lower-cased,
 * so "Ali@School.edu " and "ali@school.edu" are the same account.
 */
export const emailSchema = z.string().trim().toLowerCase().email();

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
