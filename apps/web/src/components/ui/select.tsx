import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Native select styled like Input. Native controls work best on mobile. */
export function Select({ className, children, ...props }: ComponentProps<'select'>) {
  return (
    <select
      data-slot="select"
      className={cn(
        'h-10 w-full rounded-[var(--radius-control)] border border-input bg-surface px-3 text-[15px] disabled:opacity-60',
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}
