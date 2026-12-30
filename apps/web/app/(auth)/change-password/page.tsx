'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AxiosError } from 'axios';
import { Eye, EyeOff } from 'lucide-react';
import { api } from '@/lib/api';
import { AuthUser, useAuthStore } from '@/lib/store';
import { getRoleHome } from '@/lib/roleHome';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RegisterCover } from '@/components/register-cover';
import { Loading } from '@/components/shared/Loading';

interface AuthResponse {
  success: boolean;
  data: { accessToken: string; user: AuthUser };
}

function getErrorMessage(err: unknown, fallback: string): string {
  return (err as AxiosError<{ error?: string }>).response?.data?.error ?? fallback;
}

/**
 * Shown right after sign-in when the account is still on a password someone
 * else set (bulk-imported students get a generated one). The API refuses
 * every other call until this is done. Also usable for a voluntary change.
 */
export default function ChangePasswordPage() {
  const router = useRouter();
  const { accessToken, user, setAuth, clearAuth } = useAuthStore();
  const [restoring, setRestoring] = useState(!accessToken);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // After a reload the in-memory token is gone. The refresh cookie still
  // works here: /refresh is allowed for a must-change-password account.
  useEffect(() => {
    if (accessToken) return;
    let cancelled = false;
    api
      .post<AuthResponse>('/api/auth/refresh')
      .then((res) => {
        if (cancelled) return;
        setAuth(res.data.data.accessToken, res.data.data.user);
        setRestoring(false);
      })
      .catch(() => {
        if (!cancelled) router.replace('/login');
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('The new passwords don’t match.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('Choose a password different from the current one.');
      return;
    }

    setSaving(true);
    try {
      const res = await api.post<AuthResponse>('/api/auth/change-password', { currentPassword, newPassword });
      const { accessToken: token, user: updatedUser } = res.data.data;
      setAuth(token, updatedUser);
      router.replace(getRoleHome(updatedUser.role));
    } catch (err) {
      setError(getErrorMessage(err, 'Password could not be changed. Please try again.'));
      setSaving(false);
    }
  }

  async function handleSignOut() {
    try {
      await api.post('/api/auth/logout');
    } finally {
      clearAuth();
      router.replace('/login');
    }
  }

  if (restoring) {
    return (
      <RegisterCover>
        <Loading plain rows={3} />
      </RegisterCover>
    );
  }

  const forced = Boolean(user?.mustChangePassword);
  const inputType = showPasswords ? 'text' : 'password';

  return (
    <RegisterCover>
      <div className="mb-6">
        <h1 className="text-xl font-semibold">{forced ? 'Set your own password' : 'Change password'}</h1>
        {user?.name && <p className="mt-1 text-sm text-muted-foreground">Signed in as {user.name}</p>}
      </div>

      {forced && (
        <p className="mb-4 text-sm text-muted-foreground">
          Your account was set up with a temporary password. Choose a new one to continue.
        </p>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="current-password">{forced ? 'Temporary password' : 'Current password'}</Label>
          <Input
            id="current-password"
            type={inputType}
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="new-password">New password</Label>
          <Input
            id="new-password"
            type={inputType}
            autoComplete="new-password"
            required
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            aria-describedby="new-password-hint"
          />
          <p id="new-password-hint" className="text-xs text-muted-foreground">
            At least 8 characters.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="confirm-password">Confirm new password</Label>
          <Input
            id="confirm-password"
            type={inputType}
            autoComplete="new-password"
            required
            minLength={8}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </div>

        <button
          type="button"
          onClick={() => setShowPasswords((v) => !v)}
          className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
        >
          {showPasswords ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
          {showPasswords ? 'Hide passwords' : 'Show passwords'}
        </button>

        {error && (
          <p className="text-sm text-destructive-ink" role="alert">
            {error}
          </p>
        )}

        <Button type="submit" className="w-full" disabled={saving}>
          {saving ? 'Saving...' : 'Save new password'}
        </Button>
      </form>

      <button
        type="button"
        onClick={handleSignOut}
        className="mt-6 w-full text-center text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
      >
        Sign out
      </button>
    </RegisterCover>
  );
}
