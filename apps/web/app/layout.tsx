import type { Metadata } from 'next';
import localFont from 'next/font/local';
import './globals.css';
import { Toaster } from 'sonner';
import { SWRConfig } from 'swr';
import { ThemeProvider } from '@/components/theme-provider';
import { LanguageProvider } from '@/lib/LanguageContext';
import { BrandingProvider } from '@/lib/BrandingContext';
import { FeaturesProvider } from '@/lib/FeaturesContext';
import { KeepAlive } from '@/components/keep-alive';

// The font files are in the project (app/fonts, from Google Fonts, Open Font
// License), so a build never depends on a download.
const publicSans = localFont({ src: './fonts/public-sans.woff2', weight: '100 900', variable: '--font-sans' });
const bricolage = localFont({ src: './fonts/bricolage-grotesque.woff2', weight: '200 800', variable: '--font-display' });
const notoNastaliqUrdu = localFont({
  src: './fonts/noto-nastaliq-urdu.woff2',
  weight: '400 700',
  variable: '--font-urdu',
  preload: false,
  adjustFontFallback: false,
});

// Fonts a school can choose in its branding. Not preloaded: the browser
// only downloads the one that is used.
const roboto = localFont({ src: './fonts/roboto.woff2', weight: '100 900', variable: '--font-roboto', preload: false });
const poppins = localFont({
  src: [
    { path: './fonts/poppins-400.woff2', weight: '400' },
    { path: './fonts/poppins-500.woff2', weight: '500' },
    { path: './fonts/poppins-600.woff2', weight: '600' },
  ],
  variable: '--font-poppins',
  preload: false,
});
const openSans = localFont({ src: './fonts/open-sans.woff2', weight: '300 800', variable: '--font-open-sans', preload: false });

const fontVariables = [publicSans, bricolage, notoNastaliqUrdu, roboto, poppins, openSans]
  .map((font) => font.variable)
  .join(' ');

export const metadata: Metadata = {
  title: 'EduPortal',
  description: 'School management portal',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={fontVariables} suppressHydrationWarning>
      <body>
        {/* Every SWR hook in the app shares this config. revalidateOnFocus
            is off — without it, every hook re-fetches the instant the
            browser tab regains focus, which reads as the whole page
            reloading; the cache still revalidates on reconnect/mount, this
            just stops the "flash of stale-then-fresh" on tab-switch. A
            short dedupingInterval means rapid remounts of the same page
            (e.g. clicking the same nav link twice) reuse the in-flight
            request instead of firing a second one. */}
        <SWRConfig
          value={{
            revalidateOnFocus: false,
            dedupingInterval: 5000,
          }}
        >
          <BrandingProvider>
            <FeaturesProvider>
              <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
                <LanguageProvider>
                  <KeepAlive />
                  {children}
                  <Toaster richColors position="top-right" />
                </LanguageProvider>
              </ThemeProvider>
            </FeaturesProvider>
          </BrandingProvider>
        </SWRConfig>
      </body>
    </html>
  );
}
