'use client';

import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useAuthStore } from './store';

export interface Branding {
  portalName: string;
  logoUrl: string | null;
  primaryColor: string;
  sidebarColor: string | null;
  accentColor: string;
  fontFamily: string;
  loginBgColor: string;
  loginMessage: string | null;
}

// Matches shadcn/ui's own zinc-based default theme exactly (see globals.css)
// — a school with no branding set should look pixel-identical to the
// original, unbranded EduPortal, not some other "default" color.
export const defaultBranding: Branding = {
  portalName: 'EduPortal',
  logoUrl: null,
  primaryColor: '#18181b', // zinc-900
  sidebarColor: '#09090b', // zinc-950
  accentColor: '#18181b',
  fontFamily: 'Inter',
  loginBgColor: '#ffffff',
  loginMessage: null,
};

function isDefaultBranding(b: Branding): boolean {
  return b.primaryColor === defaultBranding.primaryColor;
}

// Each school's look is cached under its own key, so two schools used on
// the same PC never see each other's colors. The old single shared key is
// only ever deleted now (see LEGACY_KEY below).
const KEY_PREFIX = 'school_branding:';
const LEGACY_KEY = 'school_branding';
// Which school logged in last on this browser — lets a portal page paint
// the right look before the session is restored after a reload.
const LAST_SCHOOL_KEY = 'school_branding_last';
// A super admin's "preview this portal" draft. Read only by a login tab
// opened with ?brandingPreview=1, never by a real portal.
const PREVIEW_KEY = 'school_branding_preview';

function readSchoolBranding(schoolId: string): Branding | null {
  try {
    const saved = localStorage.getItem(KEY_PREFIX + schoolId);
    return saved ? (JSON.parse(saved) as Branding) : null;
  } catch {
    return null; // localStorage unavailable or invalid JSON
  }
}

/** Opens the login page in a new tab painted with `draft`, without touching
 * any school's saved branding. */
export function openBrandingPreview(draft: Branding): void {
  try {
    localStorage.setItem(PREVIEW_KEY, JSON.stringify(draft));
  } catch {
    // ignore — the preview tab just shows the default look
  }
  window.open('/login?brandingPreview=1', '_blank', 'noopener,noreferrer');
}

interface BrandingContextValue {
  branding: Branding;
  setBranding: (b: Branding) => void;
  /** Repaints the DOM back to the shadcn defaults — used by the Super Admin
   * portal, which never shows a school's look. Schools' saved branding is
   * left alone. */
  resetToDefaultBranding: () => void;
}

export const BrandingContext = createContext<BrandingContextValue>({
  branding: defaultBranding,
  setBranding: () => {},
  resetToDefaultBranding: () => {},
});

/** Darkens a hex color by a fixed amount — used as the sidebar fallback when
 * no explicit sidebar color is set. */
export function darkenColor(hex: string, amount = 40): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : defaultBranding.primaryColor;
  const r = Math.max(0, parseInt(clean.slice(1, 3), 16) - amount);
  const g = Math.max(0, parseInt(clean.slice(3, 5), 16) - amount);
  const b = Math.max(0, parseInt(clean.slice(5, 7), 16) - amount);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

/** Applies branding as CSS custom properties + body font, so plain CSS
 * (`bg-primary`, `var(--brand-*)`) picks it up without a React re-render.
 *
 * This project's `--primary` (see globals.css / tailwind.config.ts:
 * `primary: { DEFAULT: 'var(--primary)' }`) holds a complete, ready-to-use
 * CSS color value (an `oklch(...)` by default) — nothing wraps it in
 * `hsl()`/`oklch()` at the point of use. A plain hex string is just as valid
 * a CSS color there, so it's set directly with no color-space conversion.
 *
 * For the *default* (unbranded) look, this deliberately does nothing to
 * `--primary` and friends — it removes any previous override instead, so
 * globals.css's own zinc theme is what actually renders, pixel-for-pixel,
 * rather than a JS-applied approximation of it. Only a school with real
 * custom branding gets its colors written as CSS variables here. */
export function applyBrandingToDOM(branding: Branding): void {
  if (typeof document === 'undefined') return;

  const root = document.documentElement;

  if (isDefaultBranding(branding)) {
    root.style.removeProperty('--primary');
    root.style.removeProperty('--brand-primary');
    root.style.removeProperty('--brand-sidebar');
    root.style.removeProperty('--brand-accent');
    root.style.removeProperty('--brand-font');
    document.body.style.fontFamily = ''; // back to the next/font Inter class default
    return;
  }

  const sidebarColor = branding.sidebarColor || darkenColor(branding.primaryColor);

  root.style.setProperty('--primary', branding.primaryColor);
  root.style.setProperty('--brand-primary', branding.primaryColor);
  root.style.setProperty('--brand-sidebar', sidebarColor);
  root.style.setProperty('--brand-accent', branding.accentColor);
  root.style.setProperty('--brand-font', branding.fontFamily);

  document.body.style.fontFamily = `${branding.fontFamily}, sans-serif`;
}

export function BrandingProvider({ children }: { children: ReactNode }) {
  // Start from the default on every render (server included) and only read
  // localStorage after mount — reading it inside the useState initializer
  // would render different markup on the server vs. the client's first
  // paint and trigger a hydration mismatch.
  const [branding, setBrandingState] = useState<Branding>(defaultBranding);
  const pathname = usePathname();
  // The login page always shows plain default EduPortal branding — a
  // school's look only applies once you're inside its portal. `/` also
  // redirects straight to /login, so it never needs a real value either.
  const isLoginPage = pathname === null || pathname === '/' || pathname.startsWith('/login');

  const schoolId = useAuthStore((state) => state.user?.schoolId ?? null);

  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_KEY);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (isLoginPage) {
      let preview: Branding | null = null;
      try {
        if (new URLSearchParams(window.location.search).get('brandingPreview') === '1') {
          const saved = localStorage.getItem(PREVIEW_KEY);
          preview = saved ? (JSON.parse(saved) as Branding) : null;
        }
      } catch {
        // ignore
      }
      applyBrandingToDOM(preview ?? defaultBranding);
      return;
    }
    // The signed-in user's school decides the look. Before the session is
    // restored, fall back to the school that logged in last on this browser.
    let id = schoolId;
    if (!id) {
      try {
        id = localStorage.getItem(LAST_SCHOOL_KEY);
      } catch {
        id = null;
      }
    }
    const saved = id ? readSchoolBranding(id) : null;
    setBrandingState(saved ?? defaultBranding);
    applyBrandingToDOM(saved ?? defaultBranding);
  }, [isLoginPage, schoolId]);

  function setBranding(b: Branding) {
    setBrandingState(b);
    // Saved under the signed-in user's school (set just before this at
    // login). A user with no school, i.e. the super admin, saves nothing.
    const id = useAuthStore.getState().user?.schoolId;
    try {
      if (id) {
        localStorage.setItem(KEY_PREFIX + id, JSON.stringify(b));
        localStorage.setItem(LAST_SCHOOL_KEY, id);
      } else {
        localStorage.removeItem(LAST_SCHOOL_KEY);
      }
    } catch {
      // ignore
    }
    // Only painted once we're off the login page — logging in shouldn't
    // flash the new colors before the redirect even happens.
    if (!isLoginPage) applyBrandingToDOM(b);
  }

  function resetToDefaultBranding() {
    setBrandingState(defaultBranding);
    try {
      localStorage.removeItem(LAST_SCHOOL_KEY);
    } catch {
      // ignore
    }
    applyBrandingToDOM(defaultBranding);
  }

  return (
    <BrandingContext.Provider value={{ branding, setBranding, resetToDefaultBranding }}>
      {children}
    </BrandingContext.Provider>
  );
}

export function useBranding(): BrandingContextValue {
  return useContext(BrandingContext);
}
