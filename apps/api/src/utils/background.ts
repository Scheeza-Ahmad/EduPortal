import { waitUntil } from '@vercel/functions';

/**
 * Work that goes on after the answer was sent. On Vercel a function can be
 * paused as soon as it has answered, so it has to be told to wait for this.
 * Anywhere else waitUntil does nothing and the work simply runs on.
 */
export function inBackground(work: Promise<unknown>, label: string): void {
  waitUntil(work.catch((err) => console.error(`[${label}] Failed in the background:`, err)));
}
