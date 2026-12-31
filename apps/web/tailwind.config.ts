import type { Config } from 'tailwindcss';
import animate from 'tailwindcss-animate';

// color-mix lets opacity variants such as bg-muted/50 work with CSS variables.
const color = (name: string) => `color-mix(in srgb, var(--${name}) calc(<alpha-value> * 100%), transparent)`;

const status = (name: string) => ({
  DEFAULT: color(name),
  foreground: color(`${name}-foreground`),
  soft: color(`${name}-soft`),
  ink: color(`${name}-ink`),
});

const config: Config = {
  darkMode: ['class'],
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './lib/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        background: color('background'),
        foreground: color('foreground'),
        card: { DEFAULT: color('card'), foreground: color('card-foreground') },
        popover: { DEFAULT: color('popover'), foreground: color('popover-foreground') },
        primary: {
          DEFAULT: color('primary'),
          foreground: color('primary-foreground'),
          ink: color('primary-ink'),
        },
        secondary: { DEFAULT: color('secondary'), foreground: color('secondary-foreground') },
        muted: { DEFAULT: color('muted'), foreground: color('muted-foreground') },
        accent: { DEFAULT: color('accent'), foreground: color('accent-foreground') },
        destructive: status('destructive'),
        warning: status('warning'),
        success: status('success'),
        info: status('info'),
        plum: status('plum'),
        border: color('border'),
        input: color('input'),
        ring: color('ring'),
        chart: {
          '1': color('chart-1'),
          '2': color('chart-2'),
          '3': color('chart-3'),
          '4': color('chart-4'),
          '5': color('chart-5'),
        },
        spine: color('spine'),
        sidebar: { DEFAULT: color('sidebar'), foreground: color('sidebar-foreground') },
      },
      fontFamily: {
        sans: ['var(--brand-font, var(--font-sans))', 'system-ui', 'sans-serif'],
        display: ['var(--brand-font, var(--font-display))', 'system-ui', 'sans-serif'],
      },
      // One scale for the whole app: 12 / 14 / 16 / 20 / 28 / 40.
      fontSize: {
        xs: ['0.75rem', '1rem'],
        sm: ['0.875rem', '1.25rem'],
        base: ['1rem', '1.5rem'],
        lg: ['1.25rem', '1.75rem'],
        xl: ['1.75rem', '2.125rem'],
        '2xl': ['1.75rem', '2.125rem'],
        '3xl': ['2.5rem', '2.75rem'],
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
    },
  },
  plugins: [animate],
};
export default config;
