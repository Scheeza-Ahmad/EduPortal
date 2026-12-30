import { ReactNode } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { formatWeekday } from '@/lib/dates';

/** Today's page of the register, at the top of every dashboard: the one
 * thing this person needs to know or do now. The red line is the margin of
 * a register page. */
export function TodayPanel({ title, summary, children }: { title: ReactNode; summary?: ReactNode; children?: ReactNode }) {
  return (
    <section
      aria-labelledby="today-title"
      className="relative rounded-lg border bg-card py-5 pl-8 pr-5 before:absolute before:inset-y-0 before:left-4 before:w-px before:bg-destructive/50 sm:pl-12 sm:before:left-7"
    >
      <p className="text-sm text-muted-foreground">{formatWeekday()}</p>
      <h1 id="today-title" className="mt-0.5 text-xl font-semibold leading-tight">
        {title}
      </h1>
      {summary && <p className="mt-1 max-w-prose text-sm text-muted-foreground">{summary}</p>}
      {children && <div className="mt-4">{children}</div>}
    </section>
  );
}

/** One line of today's page: what it is on the left, its state on the right. */
export function TodayRow({ href, label, detail, children }: { href?: string; label: ReactNode; detail?: ReactNode; children?: ReactNode }) {
  const content = (
    <>
      <span className="min-w-0">
        <span className="font-medium">{label}</span>
        {detail && <span className="block text-muted-foreground sm:ml-2 sm:inline">{detail}</span>}
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {children}
        {href && <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
      </span>
    </>
  );
  const layout = 'flex min-h-11 items-center justify-between gap-4 py-2 text-sm';
  return (
    <li className="border-t last:border-b">
      {href ? (
        <Link href={href} className={`${layout} hover:bg-muted/60`}>
          {content}
        </Link>
      ) : (
        <div className={layout}>{content}</div>
      )}
    </li>
  );
}
