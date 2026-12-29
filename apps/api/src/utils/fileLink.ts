import { z } from 'zod';

export const FILE_LINK_ERROR = 'The attachment must be a full web link that starts with https:// (or upload the file).';

/**
 * A link to an attached file. Only http(s): these links are shown to other
 * people as something to click, so a "javascript:" link must never be saved.
 */
export const fileLink = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => {
    try {
      return ['http:', 'https:'].includes(new URL(value).protocol);
    } catch {
      return false;
    }
  }, FILE_LINK_ERROR);

/** The attachment message if that's what is wrong, otherwise the form's own general one. */
export function fileLinkErrorOr(error: z.ZodError, fallback: string): string {
  return error.issues.some((i) => i.path[0] === 'fileUrl') ? FILE_LINK_ERROR : fallback;
}
