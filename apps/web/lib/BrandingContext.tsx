'use client';

import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { darkenColor, isHexColor, readableOn, textOn } from './color';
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
  /** Set at login; the login page shows it under the portal's name. */
  schoolName?: string | null;
}

export const defaultBranding: Branding = {
  portalName: 'EduPortal',
  logoUrl: null,
  primaryColor: '#2f5d9e',
  sidebarColor: null,
  accentColor: '#e0a526',
  fontFamily: 'Public Sans',
  loginBgColor: '#ffffff',
  loginMessage: null,
};

// What a school has when nobody picked a colour: the database default, or
// the default of an earlier version of this app.
const UNSET_COLORS = [defaultBranding.primaryColor, '#1a56db', '#18181b'];

/** The school's own main colour, or null when it uses the EduPortal look. */
function ownPrimary(b: Branding): string | null {
  const color = b.primaryColor?.toLowerCase();
  return isHexColor(color) && !UNSET_COLORS.includes(color) ? color : null;
}

/** The accent the school picked: the spine down the side of the portal. */
function ownSpine(b: Branding): string | null {
  const color = b.accentColor?.toLowerCase();
  // '#f97316' is the database default: not a choice.
  return isHexColor(color) && color !== defaultBranding.accentColor && color !== '#f97316' ? color : null;
}

/** The sidebar the school picked, or a dark shade of its main colour. */
function ownSidebar(b: Branding): string | null {
  const color = b.sidebarColor?.toLowerCase();
  if (isHexColor(color) && color !== '#09090b') return color;
  const primary = ownPrimary(b);
  return primary && darkenColor(primary);
}

// Loaded in app/layout.tsx. 'Inter' is the database default: not a choice.
export const BRAND_FONTS: Record<string, string> = {
  Roboto: 'var(--font-roboto)',
  Poppins: 'var(--font-poppins)',
  'Open Sans': 'var(--font-open-sans)',
};

// Backgrounds that brand-coloured text has to be readable on (globals.css:
// the darkest light surface and the lightest dark one).
const LIGHT_PAPER = '#e6ebf3';
const DARK_CARD = '#2a3650';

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

/** The look of the school that signed in last on this browser. */
function readLastBranding(): Branding | null {
  try {
    const id = localStorage.getItem(LAST_SCHOOL_KEY);
    return id ? readSchoolBranding(id) : null;
  } catch {
    return null;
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
  /** Back to the EduPortal look — used by the Super Admin
   * portal, which never shows a school's look. Schools' saved branding is
   * left alone. */
  resetToDefaultBranding: () => void;
}

export const BrandingContext = createContext<BrandingContextValue>({
  branding: defaultBranding,
  setBranding: () => {},
  resetToDefaultBranding: () => {},
});

/** Puts the school's colours and font on <html>. globals.css turns them into
 * --primary, --sidebar and so on, for light and dark mode. Text colours are
 * worked out here, so a pale or very dark brand colour stays readable. */
export function applyBrandingToDOM(branding: Branding): void {
  if (typeof document === 'undefined') return;

  const root = document.documentElement;
  const primary = ownPrimary(branding);
  // A very dark colour would leave a button invisible on a dark page.
  const primaryDark = primary && readableOn(primary, '#000000', 2.6);
  const sidebar = ownSidebar(branding);
  const spine = ownSpine(branding);
  const font = BRAND_FONTS[branding.fontFamily];

  const variables: Record<string, string | null> = {
    '--brand-primary': primary,
    '--brand-primary-foreground': primary && textOn(primary),
    '--brand-primary-dark': primaryDark,
    '--brand-primary-dark-foreground': primaryDark && textOn(primaryDark),
    '--brand-ink': primary && readableOn(primary, LIGHT_PAPER),
    '--brand-ink-dark': primary && readableOn(primary, DARK_CARD),
    '--brand-sidebar': sidebar,
    '--brand-sidebar-foreground': sidebar && textOn(sidebar),
    '--brand-spine': spine,
    '--brand-font': font ?? null,
  };
  for (const [name, value] of Object.entries(variables)) {
    if (value) root.style.setProperty(name, value);
    else root.style.removeProperty(name);
  }
  root.classList.toggle('brand-primary', primary !== null);
  root.classList.toggle('brand-sidebar', sidebar !== null);
  root.classList.toggle('brand-spine', spine !== null);
}

export function BrandingProvider({ children }: { children: ReactNode }) {
  // Start from the default on every render (server included) and only read
  // localStorage after mount — reading it inside the useState initializer
  // would render different markup on the server vs. the client's first
  // paint and trigger a hydration mismatch.
  const [branding, setBrandingState] = useState<Branding>(defaultBranding);
  const pathname = usePathname();
  // The login page always has the default EduPortal colours — a school's
  // colours only apply once you're inside its portal. `/` also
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
      // The page keeps the EduPortal colours, but greets with the name, logo
      // and message of the school that signed in last on this browser.
      setBrandingState(preview ?? readLastBranding() ?? defaultBranding);
      applyBrandingToDOM(preview ?? defaultBranding);
      return;
    }
    // The signed-in user's school decides the look. Before the session is
    // restored, fall back to the school that logged in last on this browser.
    const saved = schoolId ? readSchoolBranding(schoolId) : readLastBranding();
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
