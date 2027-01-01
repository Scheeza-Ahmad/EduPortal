import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { API_BASE_URL } from './api-url';
import { AuthUser, useAuthStore } from './store';

export const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true, // send the httpOnly refresh-token cookie
  timeout: 30000, // generous enough to ride out a cold start
});

api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

interface RetriableConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
  _networkRetry?: boolean;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface RestoredSession {
  accessToken: string;
  user: AuthUser;
}

let refreshPromise: Promise<RestoredSession | null> | null = null;

/** Swaps the refresh cookie for a new access token. Everyone who needs one at
 * the same moment shares a single request. Null = the user must sign in. */
export function refreshSession(): Promise<RestoredSession | null> {
  if (!refreshPromise) {
    refreshPromise = axios
      .post(`${API_BASE_URL}/api/auth/refresh`, {}, { withCredentials: true, timeout: 30000 })
      .then((res) => {
        const session = res.data?.data as RestoredSession | undefined;
        return session?.accessToken && session.user ? session : null;
      })
      .catch(() => null)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as RetriableConfig | undefined;

    // Rate-limited (429) — retrying immediately just spends the same limit
    // faster, so this deliberately skips the retry paths below. The backend
    // already sends a friendly `{ error: '...' }` message for this status;
    // normalize it here too in case a response ever slips through without
    // one, so no caller ever shows the raw "Request failed with status code
    // 429" AxiosError text.
    if (error.response?.status === 429) {
      const data = error.response.data as { error?: string } | undefined;
      if (!data?.error) {
        error.response.data = { success: false, error: 'Too many requests. Please wait a moment.' };
      }
      return Promise.reject(error);
    }

    // Transient failures (cold-start timeouts, connection resets, 5xx) — retry
    // once after a short delay before giving up, so a slow
    // wake-up doesn't surface as a hard error on the first request.
    // Only reads are retried. A POST/PATCH/DELETE that timed out may already
    // have been applied on the server (e.g. a fee payment), so sending it
    // again could do it twice.
    const isNetworkOrServerError =
      error.code === 'ECONNABORTED' || error.message === 'Network Error' || (error.response?.status ?? 0) >= 500;
    const isRead = (originalRequest?.method ?? 'get').toLowerCase() === 'get';
    if (isNetworkOrServerError && isRead && originalRequest && !originalRequest._networkRetry) {
      originalRequest._networkRetry = true;
      await delay(1000);
      return api(originalRequest);
    }

    // A 401 from the auth endpoints themselves (wrong credentials on login,
    // no/expired refresh cookie on /refresh, etc.) is not "my session
    // expired mid-request" — it's the auth flow's own answer. Running the
    // refresh-then-hard-redirect logic on it would force a full
    // window.location.href reload of /login, which remounts the page and
    // resets its step state back to the role-select screen, masking the
    // "Incorrect email or password" message the login page is trying to show.
    const isAuthEndpoint = /\/api\/auth\/(login|refresh|forgot-password|reset-password|change-password)/.test(
      originalRequest?.url ?? ''
    );

    // The server refuses every call until a generated password is replaced.
    // Send the user to the change-password screen instead of showing a
    // generic "failed to load" error on each widget.
    const errorCode = (error.response?.data as { code?: string } | undefined)?.code;
    if (error.response?.status === 403 && errorCode === 'PASSWORD_CHANGE_REQUIRED') {
      if (typeof window !== 'undefined' && window.location.pathname !== '/change-password') {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full reload also clears what is in memory
        window.location.assign('/change-password');
      }
      return Promise.reject(error);
    }

    if (error.response?.status === 401 && originalRequest && !originalRequest._retry && !isAuthEndpoint) {
      originalRequest._retry = true;

      const newToken = (await refreshSession())?.accessToken;

      if (newToken) {
        useAuthStore.getState().setAccessToken(newToken);
        originalRequest.headers = originalRequest.headers ?? {};
        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return api(originalRequest);
      }

      useAuthStore.getState().clearAuth();
      if (typeof window !== 'undefined') {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full reload also clears what is in memory
        window.location.assign('/login');
      }
    }

    return Promise.reject(error);
  }
);

// SWR fetcher — every endpoint here follows the `{ success, data }` envelope,
// so this unwraps straight to the `data` payload callers actually want.
export const fetcher = (url: string) => api.get(url).then((res) => res.data.data);

// Same limit as the server (api/src/utils/uploadPolicy.ts). Checked here too,
// because the host cuts off a bigger request before our server can explain it.
const MAX_UPLOAD_MB = 4;
export class FileTooLargeError extends Error {}

/** Uploads a file to Cloudinary via the backend and returns its URL. */
export async function uploadFile(file: File): Promise<string> {
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
    throw new FileTooLargeError(`File is too large. The limit is ${MAX_UPLOAD_MB} MB.`);
  }
  const formData = new FormData();
  formData.append('file', file);
  const res = await api.post<{ success: boolean; data: { url: string } }>('/api/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return res.data.data.url;
}

export default api;
