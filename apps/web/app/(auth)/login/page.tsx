'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AxiosError } from 'axios';
import Image from 'next/image';
import { Eye, EyeOff } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Branding, defaultBranding, useBranding } from '@/lib/BrandingContext';
import { defaultFeatures, SchoolFeatures, useFeatures } from '@/lib/FeaturesContext';
import { getRoleHome } from '@/lib/roleHome';
import { RegisterCover } from '@/components/register-cover';

interface LoginResponse {
  accessToken: string;
  user: { id: string; name: string; role: string; schoolId: string | null; mustChangePassword?: boolean };
  branding: Branding | null;
  features: Partial<SchoolFeatures> | null;
  schoolName: string | null;
}

type Step = 'login' | 'forgot-request' | 'forgot-reset';

const TITLES: Record<Step, string> = {
  login: 'Sign in',
  'forgot-request': 'Get a reset code',
  'forgot-reset': 'Choose a new password',
};

function getErrorMessage(err: unknown, fallback: string): string {
  const axiosErr = err as AxiosError<{ error?: string }>;
  return axiosErr.response?.data?.error ?? fallback;
}

export default function LoginPage() {
  const router = useRouter();
  const setAuth = useAuthStore((state) => state.setAuth);
  // On this page: the school that signed in last on this browser, or EduPortal.
  const { branding, setBranding } = useBranding();
  const { setFeatures } = useFeatures();

  const [step, setStep] = useState<Step>('login');
  const [loginNotice, setLoginNotice] = useState<string | null>(null);

  // --- Login form state ---
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);

  // --- Forgot password: request code state ---
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [forgotNotice, setForgotNotice] = useState<string | null>(null);

  // --- Forgot password: reset with OTP state ---
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  // The welcome email links to /login?setup=<email>: open straight on the
  // "enter code + choose password" step with the email filled in.
  useEffect(() => {
    const setupEmail = new URLSearchParams(window.location.search).get('setup');
    if (!setupEmail) return;
    setForgotEmail(setupEmail);
    setForgotNotice('Enter the 6-digit code from your welcome email and choose your password.');
    setStep('forgot-reset');
  }, []);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setLoginError(null);
    setLoginLoading(true);

    try {
      const res = await api.post<{ success: boolean; data: LoginResponse }>(
        '/api/auth/login',
        { email, password }
      );
      const { accessToken, user, branding: loginBranding, features: loginFeatures, schoolName } = res.data.data;
      setAuth(accessToken, user);

      // Super admin is the platform operator, not tied to any one school —
      // it always sees the plain default branding, never a leftover school's.
      if (user.role === 'super_admin') {
        setBranding(defaultBranding);
        setFeatures(defaultFeatures);
      } else {
        // A school with no branding gets the default look, never the last
        // school's colors left over on this browser.
        if (!loginBranding) {
          setBranding({ ...defaultBranding, schoolName });
        } else {
          setBranding({
            portalName: loginBranding.portalName || defaultBranding.portalName,
            logoUrl: loginBranding.logoUrl,
            primaryColor: loginBranding.primaryColor || defaultBranding.primaryColor,
            sidebarColor: loginBranding.sidebarColor,
            accentColor: loginBranding.accentColor || defaultBranding.accentColor,
            fontFamily: loginBranding.fontFamily || defaultBranding.fontFamily,
            loginBgColor: loginBranding.loginBgColor || defaultBranding.loginBgColor,
            loginMessage: loginBranding.loginMessage,
            schoolName,
          });
        }
        setFeatures(loginFeatures ? { ...defaultFeatures, ...loginFeatures } : defaultFeatures);
      }

      // A generated/temporary password has to be replaced before the
      // portal (or any API call) is usable.
      if (user.mustChangePassword) {
        router.push('/change-password');
        return;
      }

      router.push(getRoleHome(user.role));
    } catch (err) {
      setLoginError(getErrorMessage(err, 'Could not reach the server. Check your internet and try again.'));
      setPassword(''); // clear only the password — email stays so the user isn't retyping it
      setLoginLoading(false);
    }
  }

  async function handleForgotRequest(e: FormEvent) {
    e.preventDefault();
    setForgotError(null);
    setForgotLoading(true);

    try {
      await api.post('/api/auth/forgot-password', { email: forgotEmail });
      setForgotNotice('If that email exists, a reset code has been sent.');
      setStep('forgot-reset');
    } catch (err) {
      setForgotError(getErrorMessage(err, 'Something went wrong. Please try again.'));
    } finally {
      setForgotLoading(false);
    }
  }

  async function handleResetPassword(e: FormEvent) {
    e.preventDefault();
    setResetError(null);

    if (newPassword !== confirmPassword) {
      setResetError('Passwords do not match.');
      return;
    }

    setResetLoading(true);
    try {
      await api.post('/api/auth/reset-password', {
        email: forgotEmail,
        otp,
        newPassword,
      });

      setStep('login');
      setLoginNotice('Password reset successful. Please sign in with your new password.');
      setEmail(forgotEmail);
      setForgotEmail('');
      setForgotNotice(null);
      setOtp('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setResetError(getErrorMessage(err, 'Something went wrong. Please try again.'));
    } finally {
      setResetLoading(false);
    }
  }

  function backToLogin() {
    setStep('login');
    setForgotError(null);
    setForgotNotice(null);
  }

  return (
    <RegisterCover>
      <div className="mb-8">
        {branding.logoUrl && (
          <Image
            src={branding.logoUrl}
            alt=""
            width={200}
            height={56}
            unoptimized
            className="mb-4 h-14 w-auto max-w-full object-contain object-left"
          />
        )}
        <p className="break-words font-display text-2xl font-semibold leading-tight">{branding.portalName}</p>
        {branding.schoolName && branding.schoolName !== branding.portalName && (
          <p className="mt-1 break-words font-medium">{branding.schoolName}</p>
        )}
        {step === 'login' && branding.loginMessage && (
          <p className="mt-2 text-sm text-muted-foreground">{branding.loginMessage}</p>
        )}
      </div>

      <h1 className="mb-4 text-lg font-semibold">{TITLES[step]}</h1>

      {step === 'login' && (
        <>
          {loginNotice && (
            <p className="mb-4 rounded-md bg-success-soft px-3 py-2 text-sm text-success-ink">
              {loginNotice}
            </p>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Password</Label>
                <button
                  type="button"
                  onClick={() => setStep('forgot-request')}
                  className="text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pr-9"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {loginError && (
              <div className="rounded-md border border-destructive/40 bg-destructive-soft px-4 py-3 text-sm text-destructive-ink" role="alert">
                {loginError}
              </div>
            )}

            <Button type="submit" className="w-full" disabled={loginLoading}>
              {loginLoading ? 'Signing in...' : 'Sign in'}
            </Button>
          </form>
        </>
      )}

      {step === 'forgot-request' && (
        <>
          <p className="mb-4 text-sm text-muted-foreground">
            Enter your account email and we&apos;ll send you a reset code.
          </p>

          <form onSubmit={handleForgotRequest} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="forgot-email">Email</Label>
              <Input
                id="forgot-email"
                type="email"
                autoComplete="email"
                required
                value={forgotEmail}
                onChange={(e) => setForgotEmail(e.target.value)}
              />
            </div>

            {forgotError && (
              <p className="text-sm text-destructive-ink" role="alert">
                {forgotError}
              </p>
            )}

            <Button type="submit" className="w-full" disabled={forgotLoading}>
              {forgotLoading ? 'Sending...' : 'Send reset code'}
            </Button>

            <button
              type="button"
              onClick={backToLogin}
              className="w-full text-center text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Back to sign in
            </button>
          </form>
        </>
      )}

      {step === 'forgot-reset' && (
        <>
          {forgotNotice ? (
            <p className="mb-4 rounded-md bg-success-soft px-3 py-2 text-sm text-success-ink">
              {forgotNotice}
            </p>
          ) : (
            <p className="mb-4 text-sm text-muted-foreground">
              Enter the 6-digit code and choose a new password.
            </p>
          )}

          <form onSubmit={handleResetPassword} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="otp">Reset code</Label>
              <Input
                id="otp"
                inputMode="numeric"
                maxLength={6}
                required
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="new-password">New password</Label>
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="confirm-password">Confirm new password</Label>
              <Input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>

            {resetError && (
              <p className="text-sm text-destructive-ink" role="alert">
                {resetError}
              </p>
            )}

            <Button type="submit" className="w-full" disabled={resetLoading}>
              {resetLoading ? 'Resetting...' : 'Reset password'}
            </Button>

            <button
              type="button"
              onClick={backToLogin}
              className="w-full text-center text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Back to sign in
            </button>
          </form>
        </>
      )}

      <p className="mt-6 text-xs text-muted-foreground">Your school administrator creates your account.</p>
    </RegisterCover>
  );
}
