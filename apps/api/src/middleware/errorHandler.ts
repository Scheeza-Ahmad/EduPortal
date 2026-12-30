import { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { send } from '../utils/response';

/** Unknown address: JSON like every other answer, not Express's HTML page. */
export function notFoundHandler(req: Request, res: Response): void {
  send(res, 404, undefined, 'Not found');
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: Error, req: Request, res: Response, next: NextFunction): void {
  // The request itself was unreadable (express.json): the sender's mistake.
  const status = (err as { status?: number }).status;
  if (status === 413) {
    send(res, 413, undefined, 'This is too large to send.');
    return;
  }
  if (status === 400 && err instanceof SyntaxError) {
    send(res, 400, undefined, 'The request could not be read.');
    return;
  }

  // Changing a record that doesn't exist.
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
    send(res, 404, undefined, 'Not found');
    return;
  }

  console.error(err);
  send(res, 500, undefined, 'Internal server error');
}
