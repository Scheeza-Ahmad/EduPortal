import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { send } from '../utils/response';

export interface AccessTokenPayload {
  userId: string;
  role: string;
  schoolId: string | null;
  impersonatedBy?: string; // set when this token was issued via super-admin impersonation
  mustChangePassword?: boolean; // account still on a password someone else set
}

export interface AuthRequest extends Request {
  user?: AccessTokenPayload;
}

export const PASSWORD_CHANGE_REQUIRED = 'PASSWORD_CHANGE_REQUIRED';

function decodeBearer(req: AuthRequest, res: Response): AccessTokenPayload | null {
  const header = req.headers.authorization;

  if (!header || !header.startsWith('Bearer ')) {
    send(res, 401, undefined, 'Missing or invalid Authorization header');
    return null;
  }

  try {
    return jwt.verify(header.slice('Bearer '.length), process.env.JWT_ACCESS_SECRET as string) as AccessTokenPayload;
  } catch {
    send(res, 401, undefined, 'Invalid or expired access token');
    return null;
  }
}

export function verifyToken(req: AuthRequest, res: Response, next: NextFunction): void {
  const payload = decodeBearer(req, res);
  if (!payload) return;

  // Until the user replaces a password someone else set, the only thing
  // their token is good for is POST /api/auth/change-password.
  if (payload.mustChangePassword) {
    res.status(403).json({
      success: false,
      error: 'You need to set a new password before continuing.',
      code: PASSWORD_CHANGE_REQUIRED,
    });
    return;
  }

  req.user = payload;
  next();
}

/** Same as verifyToken, but lets a must-change-password token through. Only
 * for the change-password endpoint itself. */
export function verifyTokenAllowPasswordChange(req: AuthRequest, res: Response, next: NextFunction): void {
  const payload = decodeBearer(req, res);
  if (!payload) return;
  req.user = payload;
  next();
}
