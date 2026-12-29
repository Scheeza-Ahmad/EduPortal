import { Response } from 'express';
import { prisma } from '../utils/prisma';
import { send } from '../utils/response';
import { AuthRequest } from '../middleware/auth';

// Every role has notifications, always and only the signed-in user's own.

// GET /api/notifications?page=1&limit=50&unread=true
export async function getNotifications(req: AuthRequest, res: Response): Promise<void> {
  const userId = req.user!.userId;
  const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? '50'), 10) || 50));
  const where = { userId, ...(req.query.unread === 'true' ? { isRead: false } : {}) };

  const [notifications, total, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
      select: { id: true, type: true, message: true, isRead: true, createdAt: true },
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId, isRead: false } }),
  ]);

  send(res, 200, { notifications, page, limit, total, totalPages: Math.ceil(total / limit), unreadCount });
}

// GET /api/notifications/unread-count
export async function getUnreadCount(req: AuthRequest, res: Response): Promise<void> {
  const unreadCount = await prisma.notification.count({ where: { userId: req.user!.userId, isRead: false } });
  send(res, 200, { unreadCount });
}

// PATCH /api/notifications/:id/read
export async function markNotificationRead(req: AuthRequest, res: Response): Promise<void> {
  const { count } = await prisma.notification.updateMany({
    where: { id: req.params.id, userId: req.user!.userId },
    data: { isRead: true },
  });
  if (count === 0) {
    send(res, 404, undefined, 'Notification not found');
    return;
  }
  send(res, 200, { id: req.params.id, isRead: true });
}

// PATCH /api/notifications/read-all
export async function markAllNotificationsRead(req: AuthRequest, res: Response): Promise<void> {
  const { count } = await prisma.notification.updateMany({
    where: { userId: req.user!.userId, isRead: false },
    data: { isRead: true },
  });
  send(res, 200, { updated: count });
}
