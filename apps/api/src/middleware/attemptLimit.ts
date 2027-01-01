import { NextFunction, Request, RequestHandler, Response } from 'express';
import { countDown, countUp } from '../utils/counters';

interface AttemptLimit {
  name: string;
  max: number;
  windowMs: number;
  keyOf: (req: Request) => string;
  /** For the message: "Too many <what>." */
  what: string;
  /** Only failed tries count. */
  failuresOnly?: boolean;
}

/**
 * Limits tries on the sign-in routes, counted in the database. A try is
 * counted before it is handled, so sending many at once doesn't help; with
 * `failuresOnly` a successful one is taken off again before the answer leaves.
 */
export function attemptLimit({ name, max, windowMs, keyOf, what, failuresOnly }: AttemptLimit): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const key = `${name}|${keyOf(req)}`;
    const { hits, resetAt } = await countUp(key, windowMs);

    if (hits > max) {
      const minutes = Math.max(1, Math.ceil((resetAt.getTime() - Date.now()) / 60000));
      res.status(429).json({
        success: false,
        error: `Too many ${what}. Please try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
        retryAfterMinutes: minutes,
      });
      return;
    }

    if (failuresOnly) {
      const json = res.json.bind(res);
      res.json = (body) => {
        if (res.statusCode >= 400) return json(body);
        countDown(key)
          .catch((err) => console.error('[attemptLimit] Could not take back a successful try:', err))
          .finally(() => json(body));
        return res;
      };
    }
    next();
  };
}
