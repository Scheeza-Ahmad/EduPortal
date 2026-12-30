import crypto from 'crypto';
import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../utils/prisma';
import { send } from '../utils/response';
import { sendEmail } from '../utils/mailer';
import { AccessTokenPayload, AuthRequest } from '../middleware/auth';
import { sendSuspiciousLoginAlert } from '../jobs/suspiciousLogin';
import { emailSchema } from '../utils/email';
import { getDummyHash } from '../utils/password';
import { createPasswordCode, MAX_CODE_ATTEMPTS } from '../utils/resetCode';

// Build the timing-safe dummy hash at startup, not on the first unknown-email
// login (which would otherwise be noticeably slower than the rest).
void getDummyHash();

const REFRESH_COOKIE_NAME = 'refreshToken';
const REFRESH_COOKIE_PATH = '/api/auth';
const OTP_EXPIRY_MINUTES = 10;
// Two tabs refreshing at the same moment both send the same cookie; the
// loser of that race is not an attack. Reuse later than this is.
const REFRESH_REUSE_GRACE_MS = 30 * 1000;

// Failed-login tracker, keyed by IP. In-memory — resets on server restart,
// which is fine for a brute-force *alert*, not a hard security boundary.
const failedLoginAttempts = new Map<string, { count: number; firstAttempt: Date }>();
const SUSPICIOUS_LOGIN_THRESHOLD = 3;
const FAILED_ATTEMPT_WINDOW_MS = 15 * 60 * 1000; // matches the rate limiter window

function recordFailedLogin(ip: string, attemptedEmail: string): void {
  const now = new Date();
  const existing = failedLoginAttempts.get(ip);

  if (!existing || now.getTime() - existing.firstAttempt.getTime() > FAILED_ATTEMPT_WINDOW_MS) {
    failedLoginAttempts.set(ip, { count: 1, firstAttempt: now });
    return;
  }

  existing.count += 1;

  if (existing.count >= SUSPICIOUS_LOGIN_THRESHOLD) {
    const attempts = existing.count;
    failedLoginAttempts.delete(ip); // reset counter after alerting
    sendSuspiciousLoginAlert(ip, attemptedEmail, attempts).catch((err) =>
      console.warn('[suspiciousLogin] Alert failed:', err)
    );
  }
}

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function signAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(payload, process.env.JWT_ACCESS_SECRET as string, {
    expiresIn: process.env.JWT_ACCESS_EXPIRES ?? '15m',
  } as jwt.SignOptions);
}

function signRefreshToken(userId: string): string {
  // jti guarantees uniqueness even if two refresh tokens are issued for the
  // same user within the same second — without it the JWT (and therefore
  // its sha256 hash stored in RefreshToken.tokenHash) is fully deterministic
  // from {userId, iat, exp}, and a second call collides on the unique index.
  const jti = crypto.randomBytes(16).toString('hex');
  return jwt.sign({ userId, jti }, process.env.JWT_REFRESH_SECRET as string, {
    expiresIn: process.env.JWT_REFRESH_EXPIRES ?? '7d',
  } as jwt.SignOptions);
}

type SameSite = 'strict' | 'lax' | 'none';

// In production the frontend (Vercel) and API (Railway) are usually on
// different sites, and a SameSite=Strict/Lax cookie is never sent on a
// cross-site fetch — /refresh would always fail and every page reload would
// log the user out. So production defaults to SameSite=None (which browsers
// only accept together with Secure). Locally both run on `localhost`, which
// is same-site, so Strict works and doesn't need HTTPS.
// COOKIE_SAMESITE overrides this, e.g. `strict` once the app and API share
// one domain (app.school.pk + api.school.pk).
function cookieSameSite(): SameSite {
  const override = process.env.COOKIE_SAMESITE?.toLowerCase();
  if (override === 'strict' || override === 'lax' || override === 'none') return override;
  return process.env.NODE_ENV === 'production' ? 'none' : 'strict';
}

function baseCookieOptions() {
  const sameSite = cookieSameSite();
  return {
    httpOnly: true,
    secure: sameSite === 'none' || process.env.NODE_ENV === 'production',
    sameSite,
    path: REFRESH_COOKIE_PATH,
  };
}

function refreshCookieOptions() {
  return { ...baseCookieOptions(), maxAge: 7 * 24 * 60 * 60 * 1000 }; // 7 days
}

/**
 * Exact (already lower-cased) match first; falls back to a case-insensitive
 * match for accounts created before emails were normalised.
 */
async function findUserByEmail(email: string) {
  const exact = await prisma.user.findUnique({ where: { email } });
  if (exact) return exact;
  return prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } });
}

async function schoolIsClosed(schoolId: string | null): Promise<boolean> {
  if (!schoolId) return false; // super admin
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { isActive: true } });
  return school?.isActive === false;
}

function publicUser(user: { id: string; name: string; role: string; schoolId: string | null; mustChangePassword: boolean }) {
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    schoolId: user.schoolId,
    mustChangePassword: user.mustChangePassword,
  };
}

function accessTokenFor(user: { id: string; role: string; schoolId: string | null; mustChangePassword: boolean }): string {
  return signAccessToken({
    userId: user.id,
    role: user.role,
    schoolId: user.schoolId,
    ...(user.mustChangePassword ? { mustChangePassword: true } : {}),
  });
}

async function issueRefreshToken(userId: string, res: Response): Promise<void> {
  const rawToken = signRefreshToken(userId);
  const decoded = jwt.decode(rawToken) as { exp: number };

  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash: hashToken(rawToken),
      expiresAt: new Date(decoded.exp * 1000),
    },
  });

  res.cookie(REFRESH_COOKIE_NAME, rawToken, refreshCookieOptions());
}

/** Signs the user out everywhere. rotatedAt is cleared too, so a token that
 * was swapped seconds ago can't use the two-tabs grace to come back in. */
async function endAllSessions(db: Prisma.TransactionClient, userId: string): Promise<void> {
  await db.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  await db.refreshToken.updateMany({ where: { userId, rotatedAt: { not: null } }, data: { rotatedAt: null } });
}

function rotatedJustNow(token: { rotatedAt: Date | null } | null): boolean {
  return Boolean(token?.rotatedAt && Date.now() - token.rotatedAt.getTime() <= REFRESH_REUSE_GRACE_MS);
}

// ---------------------------------------------------------------
// POST /api/auth/login
// ---------------------------------------------------------------

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1),
});

export async function login(req: Request, res: Response): Promise<void> {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    send(res, 400, undefined, 'Invalid email or password format');
    return;
  }

  const { email, password } = parsed.data;

  const user = await findUserByEmail(email);

  // Always run one bcrypt compare, even for an unknown or deactivated
  // account, so the response time doesn't reveal which emails exist.
  const passwordMatches = await bcrypt.compare(password, user?.password ?? (await getDummyHash()));

  if (!user || !user.isActive || !passwordMatches) {
    // req.ip is the real client IP once `trust proxy` is set (see index.ts).
    recordFailedLogin(req.ip ?? 'unknown', email);
    send(res, 401, undefined, 'Invalid credentials');
    return;
  }

  // Said only after the right password, so it reveals nothing to a stranger.
  if (await schoolIsClosed(user.schoolId)) {
    send(res, 403, undefined, "Your school's portal is closed. Please contact the EduPortal administrator.");
    return;
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  const accessToken = accessTokenFor(user);

  await issueRefreshToken(user.id, res);

  // Best-effort — a branding lookup failure shouldn't block login.
  let branding = null;
  if (user.schoolId) {
    try {
      branding = await prisma.schoolSettings.findUnique({
        where: { schoolId: user.schoolId },
        select: {
          portalName: true,
          logoUrl: true,
          primaryColor: true,
          sidebarColor: true,
          accentColor: true,
          fontFamily: true,
          loginBgColor: true,
          loginMessage: true,
        },
      });
    } catch (err) {
      console.error('[login] Failed to load school branding', { schoolId: user.schoolId, err });
    }
  }

  // Best-effort — a feature-flag lookup failure shouldn't block login either.
  let features = null;
  let schoolName: string | null = null;
  if (user.schoolId) {
    try {
      const school = await prisma.school.findUnique({
        where: { id: user.schoolId },
        select: {
          name: true,
          featureParentPortal: true,
          featureAi: true,
          featureSms: true,
          featureUrdu: true,
          featureCoordinator: true,
          featureLeaveRequests: true,
          featureConsentForms: true,
          featureFinance: true,
          featureAiInsights: true,
          featureAttendance: true,
          featureTimetable: true,
          featureAnnouncements: true,
          featureCalendar: true,
          featureReportCards: true,
          featureBadges: true,
          featureMonthlyReports: true,
        },
      });
      if (school) ({ name: schoolName, ...features } = school);
    } catch (err) {
      console.error('[login] Failed to load school features', { schoolId: user.schoolId, err });
    }
  }

  send(res, 200, {
    accessToken,
    user: publicUser(user),
    branding: branding ?? null,
    features: features ?? null,
    schoolName,
  });
}

// ---------------------------------------------------------------
// POST /api/auth/logout
// ---------------------------------------------------------------

export async function logout(req: Request, res: Response): Promise<void> {
  const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];

  if (rawToken) {
    await prisma.refreshToken.deleteMany({
      where: { tokenHash: hashToken(rawToken) },
    });
  }

  // Must match the attributes the cookie was set with, or a SameSite=None
  // cookie isn't cleared.
  res.clearCookie(REFRESH_COOKIE_NAME, baseCookieOptions());
  send(res, 200, { message: 'Logged out' });
}

// ---------------------------------------------------------------
// POST /api/auth/refresh
// ---------------------------------------------------------------

export async function refresh(req: Request, res: Response): Promise<void> {
  const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
  if (!rawToken) {
    send(res, 401, undefined, 'Missing refresh token');
    return;
  }

  let decoded: { userId: string };
  try {
    decoded = jwt.verify(rawToken, process.env.JWT_REFRESH_SECRET as string) as { userId: string };
  } catch {
    send(res, 401, undefined, 'Invalid or expired refresh token');
    return;
  }

  const tokenHash = hashToken(rawToken);
  const stored = await prisma.refreshToken.findUnique({ where: { tokenHash } });

  if (stored?.rotatedAt && !rotatedJustNow(stored)) {
    // This token was already exchanged for a new one, yet someone is using
    // it again: it was copied. End every session of this user.
    await endAllSessions(prisma, stored.userId);
    await prisma.auditLog.create({
      data: { userId: stored.userId, action: 'REFRESH_TOKEN_REUSE', targetTable: 'RefreshToken', targetId: stored.id, ip: req.ip },
    });
    res.clearCookie(REFRESH_COOKIE_NAME, baseCookieOptions());
    send(res, 401, undefined, 'Session ended for security reasons. Please sign in again.');
    return;
  }

  if (!stored || (stored.revokedAt && !rotatedJustNow(stored)) || stored.expiresAt < new Date()) {
    send(res, 401, undefined, 'Refresh token no longer valid');
    return;
  }

  const user = await prisma.user.findUnique({ where: { id: decoded.userId } });
  if (!user || !user.isActive || (await schoolIsClosed(user.schoolId))) {
    send(res, 401, undefined, 'User no longer active');
    return;
  }

  // Rotate: retire the used refresh token, issue a new one + new access
  // token. Conditional, so two simultaneous refreshes can't both rotate it.
  const now = new Date();
  const { count } = await prisma.refreshToken.updateMany({
    where: { id: stored.id, revokedAt: null },
    data: { revokedAt: now, rotatedAt: now },
  });
  // Another tab swapped the same cookie a moment ago: that is normal, so
  // this one gets its own session instead of being sent to the login page.
  if (count === 0 && !rotatedJustNow(await prisma.refreshToken.findUnique({ where: { id: stored.id } }))) {
    send(res, 401, undefined, 'Refresh token no longer valid');
    return;
  }
  await issueRefreshToken(user.id, res);

  // The user comes back too: the access token lives in memory only, so after
  // a page reload this is how the portal learns who is signed in.
  send(res, 200, { accessToken: accessTokenFor(user), user: publicUser(user) });
}

// ---------------------------------------------------------------
// POST /api/auth/forgot-password
// ---------------------------------------------------------------

const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export async function forgotPassword(req: Request, res: Response): Promise<void> {
  const parsed = forgotPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    send(res, 400, undefined, 'Invalid email');
    return;
  }

  const { email } = parsed.data;
  const user = await findUserByEmail(email);

  // Always respond the same way — don't reveal whether the email exists.
  // Placeholder addresses from bulk import have no inbox: nothing to send.
  if (user && user.isActive && !user.noEmail) {
    const otp = await createPasswordCode(user.id, OTP_EXPIRY_MINUTES);

    await sendEmail({
      to: user.email,
      subject: 'EduPortal password reset code',
      html: `<p>Your password reset code is <strong>${otp}</strong>. It expires in ${OTP_EXPIRY_MINUTES} minutes.</p>`,
    });
  }

  send(res, 200, { message: 'If that email exists, a reset code has been sent.' });
}

// ---------------------------------------------------------------
// POST /api/auth/reset-password
// ---------------------------------------------------------------

const resetPasswordSchema = z.object({
  email: emailSchema,
  otp: z.string().length(6),
  newPassword: z.string().min(8),
});

export async function resetPassword(req: Request, res: Response): Promise<void> {
  const parsed = resetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    send(res, 400, undefined, 'Invalid input');
    return;
  }

  const { email, otp, newPassword } = parsed.data;

  const user = await findUserByEmail(email);
  if (!user) {
    send(res, 400, undefined, 'Invalid or expired code');
    return;
  }

  const resetToken = await prisma.passwordResetToken.findFirst({
    where: { userId: user.id, used: false, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
  });

  if (!resetToken) {
    send(res, 400, undefined, 'Invalid or expired code');
    return;
  }

  if (resetToken.attempts >= MAX_CODE_ATTEMPTS) {
    send(res, 400, undefined, 'Too many wrong codes. Request a new code.');
    return;
  }

  const otpMatches = await bcrypt.compare(otp, resetToken.otpHash);
  if (!otpMatches) {
    // Count the miss; the 5th one kills the code, so a 6-digit code can't
    // be guessed by trying.
    const updated = await prisma.passwordResetToken.update({
      where: { id: resetToken.id },
      data: { attempts: { increment: 1 } },
    });
    if (updated.attempts >= MAX_CODE_ATTEMPTS) {
      await prisma.passwordResetToken.update({ where: { id: resetToken.id }, data: { used: true } });
      send(res, 400, undefined, 'Too many wrong codes. Request a new code.');
      return;
    }
    send(res, 400, undefined, 'Invalid or expired code');
    return;
  }

  const hashedPassword = await bcrypt.hash(newPassword, 12);

  // Claim the code atomically: two requests with the same code can't both
  // reset the password.
  const claimed = await prisma.$transaction(async (tx) => {
    const { count } = await tx.passwordResetToken.updateMany({
      where: { id: resetToken.id, used: false },
      data: { used: true },
    });
    if (count === 0) return false;
    // The user chose this password themselves, so any pending forced change
    // is satisfied.
    await tx.user.update({
      where: { id: user.id },
      data: { password: hashedPassword, mustChangePassword: false },
    });
    // Whoever knew the old password is signed out everywhere.
    await endAllSessions(tx, user.id);
    return true;
  });
  if (!claimed) {
    send(res, 400, undefined, 'Invalid or expired code');
    return;
  }

  await prisma.auditLog.create({
    data: { userId: user.id, action: 'PASSWORD_RESET', targetTable: 'User', targetId: user.id, ip: req.ip },
  });

  send(res, 200, { message: 'Password reset successful' });
}

// ---------------------------------------------------------------
// POST /api/auth/change-password
// ---------------------------------------------------------------

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(128),
});

export async function changePassword(req: AuthRequest, res: Response): Promise<void> {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    send(res, 400, undefined, 'New password must be at least 8 characters');
    return;
  }
  const { currentPassword, newPassword } = parsed.data;

  // An impersonation token must never be able to change the real user's
  // password.
  if (req.user!.impersonatedBy) {
    send(res, 403, undefined, 'Password cannot be changed while impersonating');
    return;
  }

  const user = await prisma.user.findUnique({ where: { id: req.user!.userId } });
  if (!user || !user.isActive) {
    send(res, 401, undefined, 'User no longer active');
    return;
  }

  if (!(await bcrypt.compare(currentPassword, user.password))) {
    send(res, 400, undefined, 'Current password is incorrect');
    return;
  }
  if (await bcrypt.compare(newPassword, user.password)) {
    send(res, 400, undefined, 'New password must be different from the current one');
    return;
  }

  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.user.update({
      where: { id: user.id },
      data: { password: await bcrypt.hash(newPassword, 12), mustChangePassword: false },
    });
    // Sign out every other session that knew the old password; this one
    // gets a fresh refresh token below.
    await endAllSessions(tx, user.id);
    return u;
  });

  await issueRefreshToken(updated.id, res);

  await prisma.auditLog.create({
    data: { userId: updated.id, action: 'PASSWORD_CHANGE', targetTable: 'User', targetId: updated.id, ip: req.ip },
  });

  send(res, 200, { accessToken: accessTokenFor(updated), user: publicUser(updated) });
}

// Re-export type for routes that need req.user typing.
export type { AuthRequest };
