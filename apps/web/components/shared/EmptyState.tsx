import { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface EmptyStateProps {
  title: string;
  /** What will appear here, or what to do about it. */
  hint?: ReactNode;
  action?: ReactNode;
  /** Already inside a card or dialog: no border of its own. */
  plain?: boolean;
}

/** Nothing to show yet: says why, and what to do next. */
export function EmptyState({ title, hint, action, plain = false }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center gap-1 px-5 py-8 text-center text-sm',
        !plain && 'rounded-lg border border-dashed border-input'
      )}
    >
      <p className="font-medium">{title}</p>
      {hint && <p className="max-w-prose text-muted-foreground">{hint}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
