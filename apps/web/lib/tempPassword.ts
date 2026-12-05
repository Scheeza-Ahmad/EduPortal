// Mirrors apps/api/src/utils/password.ts: no 0/O, 1/l/I, because these are
// read off a printed sheet and typed in by students.
const LOWER = 'abcdefghijkmnpqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';

function randomIndex(max: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % max;
}

/** A random temporary password like "Kpw7-mXq3". The account is created with
 * mustChangePassword, so the student replaces it on first sign-in. */
export function generateTempPassword(): string {
  const all = LOWER + UPPER + DIGITS;
  const chars = [UPPER, LOWER, DIGITS].map((set) => set[randomIndex(set.length)]);
  while (chars.length < 8) chars.push(all[randomIndex(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
}
