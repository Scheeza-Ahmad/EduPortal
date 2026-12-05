'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from './api';
import { AuthUser, useAuthStore } from './store';

export const CHANGE_PASSWORD_PATH = '/change-password';

/**
 * Shared by every portal layout. The access token lives in memory only, so
 * after a page reload it's gone: this silently restores the session from the
 * httpOnly refresh cookie, including the real user (name, role), or sends the
 * user to /login. A user who still has to replace a generated password is
 * sent to /change-password instead of the portal.
 *
 * Returns true while the session is still being checked.
 */
export function useSessionGuard(): boolean {
  const router = useRouter();
  const { accessToken, user, setAuth } = useAuthStore();
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    if (accessToken && user) {
      if (user.mustChangePassword) {
        router.replace(CHANGE_PASSWORD_PATH);
        return;
      }
      setChecking(false);
      return;
    }

    let cancelled = false;

    api
      .post<{ success: boolean; data: { accessToken: string; user: AuthUser } }>('/api/auth/refresh')
      .then((res) => {
        if (cancelled) return;
        const token = res.data?.data?.accessToken;
        const restoredUser = res.data?.data?.user;
        if (!token || !restoredUser) {
          router.replace('/login');
          return;
        }
        setAuth(token, restoredUser);
        if (restoredUser.mustChangePassword) {
          router.replace(CHANGE_PASSWORD_PATH);
          return;
        }
        setChecking(false);
      })
      .catch(() => {
        if (!cancelled) router.replace('/login');
      });

    return () => {
      cancelled = true;
    };
    // Re-run only when the token changes (login, refresh, logout).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  return checking;
}
