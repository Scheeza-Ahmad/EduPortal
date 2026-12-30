'use client';

import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface ErrorStateProps {
  message: string;
  /** Loads the data again; without it the button reloads the page. */
  onRetry?: () => void;
  /** Already inside a card or dialog: no border of its own. */
  plain?: boolean;
}

/** "This couldn't be loaded", with a way to try again. */
export function ErrorState({ message, onRetry, plain = false }: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn('flex flex-col items-center gap-3 px-5 py-8 text-center', !plain && 'rounded-lg border bg-card')}
    >
      <AlertCircle className="h-6 w-6 text-destructive-ink" aria-hidden="true" />
      <p className="text-sm text-destructive-ink">{message}</p>
      <Button variant="outline" size="sm" onClick={onRetry ?? (() => window.location.reload())}>
        Try again
      </Button>
    </div>
  );
}
