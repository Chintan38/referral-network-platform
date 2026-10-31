import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

const alertVariants = cva('rounded-[var(--radius-control)] border px-3 py-2.5 text-[15px]', {
  variants: {
    tone: {
      info: 'border-brand/30 bg-brand/6',
      success: 'border-success/30 bg-success/8',
      warning: 'border-warning/30 bg-warning/8',
      danger: 'border-danger/30 bg-danger/8 text-danger',
    },
  },
  defaultVariants: { tone: 'info' },
});

export function Alert({
  className,
  tone,
  ...props
}: ComponentProps<'div'> & VariantProps<typeof alertVariants>) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cn(alertVariants({ tone }), className)}
      {...props}
    />
  );
}
