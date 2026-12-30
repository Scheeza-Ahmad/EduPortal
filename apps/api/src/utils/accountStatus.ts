import { prisma } from './prisma';

/**
 * An access token stays valid for 15 minutes, but a deactivated user or a
 * closed school must lose access right away. Every request therefore checks
 * the account, with a short memory so it doesn't cost a query each time.
 * Whatever changes an account calls forgetAccount(), so on this server the
 * change applies to the very next request.
 */
const REMEMBER_MS = 30 * 1000;
const MAX_REMEMBERED = 5000;

interface AccountStatus {
  role: string;
  active: boolean;
}

const remembered = new Map<string, { status: AccountStatus | null; until: number }>();

export async function getAccountStatus(userId: string): Promise<AccountStatus | null> {
  const known = remembered.get(userId);
  if (known && known.until > Date.now()) return known.status;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, isActive: true, school: { select: { isActive: true } } },
  });
  // A super admin has no school.
  const status = user ? { role: user.role, active: user.isActive && user.school?.isActive !== false } : null;

  if (remembered.size >= MAX_REMEMBERED) remembered.clear();
  remembered.set(userId, { status, until: Date.now() + REMEMBER_MS });
  return status;
}

export function forgetAccount(userId: string): void {
  remembered.delete(userId);
}

/** For changes that affect many users at once, such as closing a school. */
export function forgetAllAccounts(): void {
  remembered.clear();
}
