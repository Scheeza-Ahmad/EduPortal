import crypto from 'crypto';
import bcrypt from 'bcryptjs';

// No 0/O, 1/l/I — generated passwords are read off a printed sheet and
// typed in by students, so ambiguous characters cause avoidable lockouts.
const LOWER = 'abcdefghijkmnpqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';

function pick(chars: string): string {
  return chars[crypto.randomInt(chars.length)];
}

/**
 * A random, single-use password for accounts created on someone's behalf,
 * e.g. "Kpw7-mXq3". Always contains upper, lower and digits, so it satisfies
 * any password rule we have. The account is flagged mustChangePassword, so
 * this only has to survive until the first login.
 */
export function generateTempPassword(): string {
  const all = LOWER + UPPER + DIGITS;
  const chars = [pick(UPPER), pick(LOWER), pick(DIGITS)];
  while (chars.length < 8) chars.push(pick(all));

  // Fisher–Yates with a CSPRNG so the guaranteed classes aren't always first.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
}

// A real bcrypt hash (cost 12) of a random string nobody knows. Compared
// against when the email doesn't exist, so a wrong email takes as long as a
// wrong password and response time doesn't reveal which emails are real.
let dummyHash: string | null = null;
export async function getDummyHash(): Promise<string> {
  if (!dummyHash) {
    dummyHash = await bcrypt.hash(crypto.randomBytes(16).toString('hex'), 12);
  }
  return dummyHash;
}
