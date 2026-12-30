import { ReactNode } from 'react';
import { cn } from '@/lib/utils';

const TONES = {
  plain: 'text-foreground',
  good: 'text-success-ink',
  due: 'text-warning-ink',
  bad: 'text-destructive-ink',
} as const;

/** One figure with its label. The colour only says whether the figure is
 * good, due or a problem, so most cards stay plain. */
export function StatCard({
  label,
  value,
  tone = 'plain',
  children,
}: {
  label: string;
  value: string;
  tone?: keyof typeof TONES;
  children?: ReactNode;
}) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className={cn('mt-1 break-words font-display text-lg font-semibold', TONES[tone])}>{value}</p>
      {children}
    </div>
  );
}
