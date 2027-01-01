import crypto from 'crypto';
import { Router } from 'express';
import { runHourlyJobs } from '../jobs';
import { inBackground } from '../utils/background';
import { send } from '../utils/response';

const router = Router();

function isSecret(header: string | undefined): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header) return false;
  const hash = (value: string) => crypto.createHash('sha256').update(value).digest();
  return crypto.timingSafeEqual(hash(header), hash(`Bearer ${secret}`));
}

// POST /api/jobs/run: called every hour by the database, not by a person.
// Closed when CRON_SECRET is not set, as on a server that runs its own clock.
router.post('/run', (req, res) => {
  if (!isSecret(req.headers.authorization)) {
    send(res, 401, undefined, 'Unauthorized');
    return;
  }
  inBackground(runHourlyJobs(), 'jobs');
  send(res, 202, { started: true });
});

export default router;
