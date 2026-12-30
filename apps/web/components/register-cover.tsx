import { ReactNode } from 'react';

/** The closed school register, for the pages before a portal opens: its
 * cloth spine, its cover, and the paper label everything is written on. */
export function RegisterCover({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-screen items-center justify-center bg-sidebar py-10 pl-8 pr-4 sm:pl-12 sm:pr-8">
      <div className="absolute inset-y-0 left-0 w-4 bg-spine sm:w-6" aria-hidden="true" />
      <main className="w-full max-w-md rounded-md bg-card p-2 text-card-foreground shadow-xl">
        <div className="rounded border border-input px-5 py-8 sm:px-8">{children}</div>
      </main>
    </div>
  );
}
