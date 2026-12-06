import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { prisma } from './prisma';

/** Wrong codes allowed before a code stops working. */
export const MAX_CODE_ATTEMPTS = 5;

/**
 * Issues a new 6-digit code for setting a password (forgot-password, or the
 * welcome email of a new account) and returns it in plain text for the
 * email. Any earlier unused code of the user stops working, so only the
 * latest email counts.
 */
export async function createPasswordCode(userId: string, validForMinutes: number): Promise<string> {
  const code = crypto.randomInt(100000, 1000000).toString();
  const otpHash = await bcrypt.hash(code, 12);
  await prisma.$transaction([
    prisma.passwordResetToken.updateMany({ where: { userId, used: false }, data: { used: true } }),
    prisma.passwordResetToken.create({
      data: { userId, otpHash, expiresAt: new Date(Date.now() + validForMinutes * 60 * 1000) },
    }),
  ]);
  return code;
}
