import type { ReactNode } from 'react';
import { Alert } from './ui/alert';
import { Button } from './ui/button';
import { errorMessage } from '@/lib/use-api';
import { cn } from '@/lib/utils';

/** Placeholder rows shown while a list loads. */
export function LoadingList({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn('space-y-3', className)} aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading…</span>
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className="h-20 animate-pulse rounded-[var(--radius-panel)] border border-line bg-surface"
        />
      ))}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <Alert tone="danger" className="flex flex-wrap items-center justify-between gap-3">
      <span>{errorMessage(error)}</span>
      {onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </Alert>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-[var(--radius-panel)] border border-dashed border-line bg-surface px-5 py-10 text-center">
      <p className="font-semibold">{title}</p>
      {children ? (
        <div className="mx-auto mt-2 max-w-md text-[15px] text-muted">{children}</div>
      ) : null}
      {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
    </div>
  );
}

/** A bordered panel used for list items and form sections. */
export function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        'rounded-[var(--radius-panel)] border border-line bg-surface p-4 sm:p-5',
        className,
      )}
    >
      {children}
    </div>
  );
}
