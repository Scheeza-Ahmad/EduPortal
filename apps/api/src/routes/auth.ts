import { NextFunction, Request, Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  changePassword,
  forgotPassword,
  login,
  logout,
  refresh,
  resetPassword,
} from '../controllers/auth.controller';
import { verifyTokenAllowPasswordChange } from '../middleware/auth';
import { userOrIpKey } from '../middleware/rateLimits';
import { normalizeEmail } from '../utils/email';
import { send } from '../utils/response';

const router = Router();

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes

// A static message can't tell the user how long they're locked for.
// `req.rateLimit.resetTime` is the moment this key's window clears, so the
// remaining minutes go straight into the JSON body — CORS doesn't expose the
// RateLimit-* headers, so the frontend couldn't read them anyway.
function lockoutHandler(what: string) {
  return (req: Request, res: Response) => {
    // express-rate-limit attaches this at runtime but doesn't augment the
    // global Express.Request type for it.
    const resetTime = (req as unknown as { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime;
    const minutes = resetTime ? Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 60000)) : 15;
    const unit = `minute${minutes === 1 ? '' : 's'}`;

    res.status(429).json({
      success: false,
      error: `Too many ${what}. Please try again in ${minutes} ${unit}.`,
      retryAfterMinutes: minutes,
    });
  };
}

/** Rate-limit key: client IP + the email being tried. On a school network
 * many students share one public IP, so an IP-only key would let one
 * student's typos lock out the whole computer lab. */
function ipAndEmailKey(req: Request): string {
  const email = typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : '';
  return `${req.ip}|${email}`;
}

// 5 wrong passwords for one account from one IP → that pair waits 15 min.
// Successful logins don't count.
const loginLimiter = rateLimit({
  windowMs: WINDOW_MS,
  max: 5,
  skipSuccessfulRequests: true,
  keyGenerator: ipAndEmailKey,
  standardHeaders: true,
  legacyHeaders: false,
  handler: lockoutHandler('failed sign-in attempts'),
});

// Backstop against one IP spraying passwords across many accounts. High
// enough that a whole school making the odd typo in the morning won't
// reach it; one account is still locked after 5 wrong tries (above).
const loginIpLimiter = rateLimit({
  windowMs: WINDOW_MS,
  max: 100,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  handler: lockoutHandler('failed sign-in attempts from this network'),
});

// Each request sends an email, so this counts every request, not just
// failures.
const forgotPasswordLimiter = rateLimit({
  windowMs: WINDOW_MS,
  max: 3,
  keyGenerator: ipAndEmailKey,
  standardHeaders: true,
  legacyHeaders: false,
  handler: lockoutHandler('reset code requests'),
});

const resetPasswordLimiter = rateLimit({
  windowMs: WINDOW_MS,
  max: 5,
  skipSuccessfulRequests: true,
  keyGenerator: ipAndEmailKey,
  standardHeaders: true,
  legacyHeaders: false,
  handler: lockoutHandler('wrong reset codes'),
});

const changePasswordLimiter = rateLimit({
  windowMs: WINDOW_MS,
  max: 10,
  skipSuccessfulRequests: true,
  // Per user: on day one a whole class sets new passwords from one IP.
  keyGenerator: userOrIpKey,
  standardHeaders: true,
  legacyHeaders: false,
  handler: lockoutHandler('password change attempts'),
});

/**
 * The refresh cookie is SameSite=None in production (see auth.controller),
 * so the browser would attach it to a request started by any site. Browsers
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
