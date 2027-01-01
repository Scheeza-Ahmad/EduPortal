import { NextFunction, Request, Response, Router } from 'express';
import {
  changePassword,
  forgotPassword,
  login,
  logout,
  refresh,
  resetPassword,
} from '../controllers/auth.controller';
import { attemptLimit } from '../middleware/attemptLimit';
import { verifyTokenAllowPasswordChange } from '../middleware/auth';
import { userOrIpKey } from '../middleware/rateLimits';
import { normalizeEmail } from '../utils/email';
import { send } from '../utils/response';

const router = Router();

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes

/** Rate-limit key: client IP + the email being tried. On a school network
 * many students share one public IP, so an IP-only key would let one
 * student's typos lock out the whole computer lab. */
function ipAndEmailKey(req: Request): string {
  const email = typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : '';
  return `${req.ip}|${email}`;
}

// 5 wrong passwords for one account from one IP → that pair waits 15 min.
// Successful logins don't count.
const loginLimiter = attemptLimit({
  name: 'login',
  max: 5,
  windowMs: WINDOW_MS,
  keyOf: ipAndEmailKey,
  what: 'failed sign-in attempts',
  failuresOnly: true,
});

// Backstop against one IP spraying passwords across many accounts. High
// enough that a whole school making the odd typo in the morning won't
// reach it; one account is still locked after 5 wrong tries (above).
const loginIpLimiter = attemptLimit({
  name: 'login-ip',
  max: 100,
  windowMs: WINDOW_MS,
  keyOf: (req) => req.ip ?? '',
  what: 'failed sign-in attempts from this network',
  failuresOnly: true,
});

// Each request sends an email, so this counts every request, not just
// failures.
const forgotPasswordLimiter = attemptLimit({
  name: 'forgot-password',
  max: 3,
  windowMs: WINDOW_MS,
  keyOf: ipAndEmailKey,
  what: 'reset code requests',
});

const resetPasswordLimiter = attemptLimit({
  name: 'reset-password',
  max: 5,
  windowMs: WINDOW_MS,
  keyOf: ipAndEmailKey,
  what: 'wrong reset codes',
  failuresOnly: true,
});

const changePasswordLimiter = attemptLimit({
  name: 'change-password',
  max: 10,
  windowMs: WINDOW_MS,
  // Per user: on day one a whole class sets new passwords from one IP.
  keyOf: userOrIpKey,
  what: 'password change attempts',
  failuresOnly: true,
});

/**
 * The refresh cookie can be SameSite=None (see auth.controller), and then
 * the browser would attach it to a request started by any site. Browsers
 * always send Origin on a cross-origin POST, so rejecting any Origin other
 * than our frontend stops another site from logging users out. (/refresh
 * is already safe from reading — CORS hides the response — this covers it
 * too.)
 */
function requireTrustedOrigin(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  const allowed = process.env.FRONTEND_URL?.replace(/\/$/, '');
  if (origin && allowed && origin !== allowed) {
    send(res, 403, undefined, 'Request origin not allowed');
    return;
  }
  next();
}

router.post('/login', loginIpLimiter, loginLimiter, login);
router.post('/logout', requireTrustedOrigin, logout);
router.post('/refresh', requireTrustedOrigin, refresh);
router.post('/forgot-password', forgotPasswordLimiter, forgotPassword);
router.post('/reset-password', resetPasswordLimiter, resetPassword);
router.post('/change-password', changePasswordLimiter, verifyTokenAllowPasswordChange, changePassword);

export default router;
