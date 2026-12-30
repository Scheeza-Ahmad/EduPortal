import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { send } from '../utils/response';
import { getAccountStatus } from '../utils/accountStatus';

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

async function readToken(req: AuthRequest, res: Response): Promise<AccessTokenPayload | null> {
  const header = req.headers.authorization;

  if (!header || !header.startsWith('Bearer ')) {
    send(res, 401, undefined, 'Missing or invalid Authorization header');
    return null;
  }

  let payload: AccessTokenPayload;
  try {
    payload = jwt.verify(header.slice('Bearer '.length), process.env.JWT_ACCESS_SECRET as string) as AccessTokenPayload;
  } catch {
    send(res, 401, undefined, 'Invalid or expired access token');
    return null;
  }

  // Deactivated, school closed, or the role changed since this token was
  // issued. With 401 the web app asks for a new token: that gives the new
  // role, or sends the user to the login page.
  const account = await getAccountStatus(payload.userId);
  if (!account?.active || account.role !== payload.role) {
    send(res, 401, undefined, 'Please sign in again.');
    return null;
  }
  return payload;
}

export async function verifyToken(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const payload = await readToken(req, res);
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
export async function verifyTokenAllowPasswordChange(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const payload = await readToken(req, res);
  if (!payload) return;
  req.user = payload;
  next();
}
