'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AxiosError } from 'axios';
import { ArrowLeft, Eye, EyeOff, Lock } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Branding, defaultBranding, useBranding } from '@/lib/BrandingContext';
import { defaultFeatures, SchoolFeatures, useFeatures } from '@/lib/FeaturesContext';
import { ROLE_HOME } from '@/lib/roleHome';

interface LoginResponse {
  accessToken: string;
  user: { id: string; name: string; role: string; schoolId: string | null; mustChangePassword?: boolean };
  branding: Branding | null;
  features: Partial<SchoolFeatures> | null;
}

type RoleValue = keyof typeof ROLE_HOME;

interface RoleInfo {
  value: RoleValue;
  label: string;
  icon: string;
  description: string;
  loginTitle: string;
}

const ROLES: RoleInfo[] = [
  { value: 'super_admin', label: 'Super Admin', icon: '🛡️', description: 'Platform management', loginTitle: 'Super Admin Login' },
  { value: 'school_admin', label: 'School Admin', icon: '🏫', description: 'School operations', loginTitle: 'School Admin Login' },
  { value: 'teacher', label: 'Teacher', icon: '👨‍🏫', description: 'Classes & activities', loginTitle: 'Teacher Login' },
  { value: 'student', label: 'Student', icon: '🎓', description: 'My learning', loginTitle: 'Student Login' },
  { value: 'finance', label: 'Finance', icon: '💰', description: 'Fees & payments', loginTitle: 'Finance Officer Login' },
  { value: 'coordinator', label: 'Coordinator', icon: '🎯', description: 'Wing supervision', loginTitle: 'Coordinator Login' },
];

type Step = 'role-select' | 'login' | 'forgot-request' | 'forgot-reset';

function roleLabel(role: string): string {
  return ROLES.find((r) => r.value === role)?.label ?? role;
}

// A coordinator is an elevated teacher account — picking "Teacher" on the
// role-select screen and logging in with coordinator credentials is not a
// mismatch, it's the expected path for a promoted teacher.
function rolesCompatible(selected: RoleValue, actual: string): boolean {
  if (selected === actual) return true;
  if (selected === 'teacher' && actual === 'coordinator') return true;
  return false;
}

function getErrorMessage(err: unknown, fallback: string): string {
  const axiosErr = err as AxiosError<{ error?: string }>;
  return axiosErr.response?.data?.error ?? fallback;
}

// The visible role-select grid excludes Super Admin — platform admin access
// is reached through the subtle "Platform admin?" link at the bottom instead,
// so the login screen doesn't advertise it to ordinary school staff.
const VISIBLE_ROLES = ROLES.filter((r) => r.value !== 'super_admin');

export default function LoginPage() {
  const router = useRouter();
  const setAuth = useAuthStore((state) => state.setAuth);
  const { setBranding } = useBranding();
  const { setFeatures } = useFeatures();

  const [step, setStep] = useState<Step>('role-select');
  const [selectedRole, setSelectedRole] = useState<RoleInfo>(ROLES[1]);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);

  // --- Login form state ---
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [roleMismatchNotice, setRoleMismatchNotice] = useState<string | null>(null);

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

  function chooseRole(role: RoleInfo) {
    setSelectedRole(role);
    setLoginError(null);
    setEmail('');
    setPassword('');
    setStep('login');
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setLoginError(null);
    setRoleMismatchNotice(null);
    setLoginLoading(true);

    try {
      const res = await api.post<{ success: boolean; data: LoginResponse }>(
        '/api/auth/login',
        { email, password }
      );
      const { accessToken, user, branding: loginBranding, features: loginFeatures } = res.data.data;
      setAuth(accessToken, user);
      const destination = ROLE_HOME[user.role] ?? '/login';

      // Super admin is the platform operator, not tied to any one school —
      // it always sees the plain default branding, never a leftover school's.
      if (user.role === 'super_admin') {
        setBranding(defaultBranding);
        setFeatures(defaultFeatures);
      } else {
        // A school with no branding gets the default look, never the last
        // school's colors left over on this browser.
        if (!loginBranding) {
          setBranding(defaultBranding);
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

      // The role picked in Step 1 is purely for theming — the backend's
      // actual role from the credentials decides where the user lands. If
      // they don't match, tell the user clearly why they're being sent
      // somewhere other than the portal they clicked, instead of silently
      // redirecting them and letting it look like a bug.
      if (!rolesCompatible(selectedRole.value, user.role)) {
        setRoleMismatchNotice(
          `This account is registered as a ${roleLabel(user.role)}, not a ${selectedRole.label}. Redirecting you to the ${roleLabel(user.role)} portal...`
        );
        setLoginLoading(false);
        setTimeout(() => router.push(destination), 1800);
        return;
      }

      router.push(destination);
    } catch (err) {
      setLoginError(getErrorMessage(err, 'Incorrect email or password. Please try again.'));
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

  // ---------------------------------------------------------------
  // STEP 1 — Role selection
  // ---------------------------------------------------------------
  if (step === 'role-select') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background px-6 py-12">
        <div className="w-full max-w-3xl text-center">
          <h1 className="text-3xl font-semibold tracking-tight">Welcome to EduPortal</h1>
          <p className="mt-2 text-sm text-muted-foreground">Select your role to continue</p>

          <div className="mt-10 grid grid-cols-2 gap-4 sm:grid-cols-3">
            {VISIBLE_ROLES.map((role) => {
              return (
                <button
                  key={role.value}
                  onClick={() => chooseRole(role)}
                  className="flex flex-col items-center gap-2 rounded-lg border bg-card p-5 text-center transition-colors hover:border-primary hover:bg-accent"
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-2xl" aria-hidden="true">
                    {role.icon}
                  </div>
                  <span className="text-sm font-semibold">{role.label}</span>
                  <span className="text-xs text-muted-foreground">{role.description}</span>
                </button>
              );
            })}
          </div>

          <button
            onClick={() => chooseRole(ROLES.find((r) => r.value === 'super_admin')!)}
            className="mt-10 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            School staff? Select your role above. Platform admin?{' '}
            <span className="underline underline-offset-2">Click here</span>
          </button>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------
  // STEP 2 — Login / forgot-password forms
  // ---------------------------------------------------------------
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-6 py-12">
      <div className="w-full max-w-sm">
        <button
          onClick={() => setStep('role-select')}
          className="mb-6 flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Choose a different role
        </button>

        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-muted text-xl" aria-hidden="true">
            {selectedRole.icon}
          </div>
          <div>
            <h1 className="text-lg font-semibold">
              {step === 'login' ? selectedRole.loginTitle : selectedRole.label}
            </h1>
            {step === 'login' && <p className="text-xs text-muted-foreground">Sign in to continue</p>}
          </div>
        </div>

        {step === 'login' && (
          <>
            {loginNotice && (
              <p className="mb-4 rounded-md bg-success-soft px-3 py-2 text-sm text-success-ink">
                {loginNotice}
              </p>
            )}

            {roleMismatchNotice && (
              <p className="mb-4 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-ink">
                {roleMismatchNotice}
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
                <p className="text-sm text-destructive" role="alert">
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
            <p className="mb-4 text-sm text-muted-foreground">
              Enter the 6-digit code and choose a new password.
            </p>

            {forgotNotice && (
              <p className="mb-4 rounded-md bg-success-soft px-3 py-2 text-sm text-success-ink">
                {forgotNotice}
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
                <p className="text-sm text-destructive" role="alert">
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

        <div className="mt-6 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
          <Lock className="h-3.5 w-3.5" />
          <span>Accounts are created by your school administrator.</span>
        </div>
      </div>
    </div>
  );
}
