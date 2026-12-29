import { Request } from 'express';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { AccessTokenPayload } from './auth';

/**
 * A whole school usually sits behind one public IP. Counting requests per IP
 * made everyone share one allowance, and a busy morning locked the entire
 * school out. So signed-in requests are counted per user. The token's
 * signature is checked, so a made-up token can't be used to get a fresh
 * allowance.
 */
function signedInUserId(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;
  try {
    const payload = jwt.verify(header.slice('Bearer '.length), process.env.JWT_ACCESS_SECRET as string) as AccessTokenPayload;
    return payload.userId ?? null;
  } catch {
    return null;
  }
}

export function userOrIpKey(req: Request): string {
  const userId = signedInUserId(req);
  return userId ? `user:${userId}` : `ip:${req.ip}`;
}

const PER_USER = 1000; // about 200 page views in 15 minutes
// Without a token: sign-in, session refresh and expired-token calls from
// everyone on the network. Wrong passwords have their own, stricter limits
// in routes/auth.ts.
const PER_IP = 5000;

export const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: (req) => (signedInUserId(req) ? PER_USER : PER_IP),
  keyGenerator: userOrIpKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many requests. Please wait a moment.' },
});
