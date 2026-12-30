import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

interface LoadingProps {
  rows?: number;
  /** Already inside a card or dialog: no border of its own. */
  plain?: boolean;
}

/** Stands in for a list or table while it loads, at about the same size. */
export function Loading({ rows = 4, plain = false }: LoadingProps) {
  return (
    <div role="status" className={cn(!plain && 'rounded-lg border bg-card p-5')}>
      <span className="sr-only">Loading</span>
      <div className="divide-y">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center justify-between gap-6 py-3.5 first:pt-0 last:pb-0">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-4 w-1/5" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Stands in for a dashboard: the "today" panel, figures and two cards. */
export function LoadingDashboard({ figures = 4 }: { figures?: number }) {
  return (
    <div role="status" className="space-y-6">
      <span className="sr-only">Loading</span>
      <div className="space-y-4 rounded-lg border bg-card p-5">
        <Skeleton className="h-6 w-56" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: figures }).map((_, i) => (
          <div key={i} className="space-y-3 rounded-lg border bg-card p-4">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-6 w-14" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Loading rows={5} />
        <Loading rows={5} />
      </div>
    </div>
  );
}
