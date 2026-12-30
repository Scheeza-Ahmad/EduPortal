'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/dates';
import { Notification, notificationLabel, useUnreadNotifications } from '@/lib/notifications';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Loading } from '@/components/shared/Loading';
import { ErrorState } from '@/components/shared/ErrorState';
import { EmptyState } from '@/components/shared/EmptyState';

const PAGE_SIZE = 50;

interface NotificationsResponse {
  success: boolean;
  data: { notifications: Notification[]; total: number };
}

/** The signed-in user's notifications. The same page is used in every portal. */
export function NotificationsPage() {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const { unreadCount, refreshUnreadCount } = useUnreadNotifications();

  const fetchPage = useCallback(async (pageToLoad: number) => {
    const res = await api.get<NotificationsResponse>('/api/notifications', {
      params: { page: pageToLoad, limit: PAGE_SIZE },
    });
    return res.data.data;
  }, []);

  const loadFirstPage = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchPage(1);
      setNotifications(data.notifications);
      setTotal(data.total);
      setPage(1);
    } catch {
      setLoadError('Failed to load notifications.');
    } finally {
      setLoading(false);
    }
  }, [fetchPage]);

  useEffect(() => {
    loadFirstPage();
  }, [loadFirstPage]);

  async function loadMore() {
    setLoadingMore(true);
    setActionError(null);
    try {
      const data = await fetchPage(page + 1);
      // A notification that arrived meanwhile shifts the pages by one, so
      // the next page can repeat a row that is already shown.
      setNotifications((list) => {
        const shown = new Set(list.map((n) => n.id));
        return [...list, ...data.notifications.filter((n) => !shown.has(n.id))];
      });
      setTotal(data.total);
      setPage(page + 1);
    } catch {
      setActionError('Failed to load older notifications.');
    } finally {
      setLoadingMore(false);
    }
  }

  async function markAsRead(id: string) {
    setMarkingId(id);
    setActionError(null);
    try {
      await api.patch(`/api/notifications/${id}/read`);
      setNotifications((list) => list.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
      refreshUnreadCount();
    } catch {
      setActionError('Failed to update the notification.');
    } finally {
      setMarkingId(null);
    }
  }

  async function markAllAsRead() {
    setMarkingAll(true);
    setActionError(null);
    try {
      await api.patch('/api/notifications/read-all');
      setNotifications((list) => list.map((n) => ({ ...n, isRead: true })));
      refreshUnreadCount();
    } catch {
      setActionError('Failed to mark all as read.');
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Notifications</h1>
        {!loading && unreadCount > 0 && (
          <Button variant="outline" size="sm" onClick={markAllAsRead} disabled={markingAll}>
            {markingAll ? 'Marking...' : 'Mark all as read'}
          </Button>
        )}
      </div>

      {actionError && (
        <p className="text-sm text-destructive" role="alert">
          {actionError}
        </p>
      )}

      {loading ? (
        <Loading />
      ) : loadError ? (
        <div className="flex items-center gap-3">
          <ErrorState message={loadError} />
          <Button variant="outline" size="sm" onClick={loadFirstPage}>
            Retry
          </Button>
        </div>
      ) : notifications.length === 0 ? (
        <EmptyState title="No notifications yet" hint="Announcements, grades and requests for you will appear here." />
      ) : (
        <div className="space-y-2">
          {notifications.map((n) => (
            <Card key={n.id} className={cn(!n.isRead && 'border-primary')}>
              <CardHeader className="flex-row items-start justify-between space-y-0 pb-2">
                <div className="flex flex-wrap items-center gap-2">
                  {!n.isRead && <span className="h-2 w-2 rounded-full bg-primary" aria-label="Unread" role="img" />}
                  <Badge variant="outline" className="text-xs">
                    {notificationLabel(n.type)}
                  </Badge>
                  <CardTitle className="text-sm font-normal text-muted-foreground">
                    {formatDateTime(n.createdAt)}
                  </CardTitle>
                </div>
                {!n.isRead && (
                  <Button variant="ghost" size="sm" disabled={markingId === n.id} onClick={() => markAsRead(n.id)}>
                    {markingId === n.id ? '...' : 'Mark as read'}
                  </Button>
                )}
              </CardHeader>
              <CardContent>
                <p className={cn('text-sm', !n.isRead && 'font-medium')}>{n.message}</p>
              </CardContent>
            </Card>
          ))}
          {notifications.length < total && (
            <Button variant="outline" size="sm" onClick={loadMore} disabled={loadingMore}>
              {loadingMore ? 'Getting older ones...' : 'Show older'}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
