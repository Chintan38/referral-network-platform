'use client';

import { useRef, useState } from 'react';
import { cn } from '@/lib/utils';

interface OtpInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Called once all digits are entered. */
  onComplete?: (value: string) => void;
  length?: number;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
}

/**
 * One real input (so paste, SMS/email autofill and screen readers work) drawn as separate digit
 * cells. The active cell is marked with the marigold bar.
 */
export function OtpInput({
  value,
  onChange,
  onComplete,
  length = 6,
  disabled,
  invalid,
  autoFocus,
}: OtpInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const active = Math.min(value.length, length - 1);

  return (
    <div className="relative w-fit" onClick={() => inputRef.current?.focus()}>
      <input
        ref={inputRef}
        value={value}
        onChange={(event) => {
          const digits = event.target.value.replace(/\D/g, '').slice(0, length);
          onChange(digits);
          if (digits.length === length) onComplete?.(digits);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="\d*"
        maxLength={length}
        disabled={disabled}
        autoFocus={autoFocus}
        aria-label={`${length}-digit sign-in code`}
        aria-invalid={invalid || undefined}
        className="absolute inset-0 z-10 h-full w-full cursor-text opacity-0"
      />
      <div className="flex gap-2 sm:gap-3" aria-hidden="true">
        {Array.from({ length }, (_, index) => {
          const digit = value[index] ?? '';
          const isActive = focused && index === active && !disabled;
          return (
            <div
              key={index}
              className={cn(
                'relative flex h-16 w-11 items-center justify-center rounded-[var(--radius-control)] border bg-surface text-3xl font-semibold tabular-nums sm:w-12',
                invalid ? 'border-danger' : 'border-line',
                index === 2 && 'mr-2 sm:mr-3',
              )}
            >
              {digit}
              <span
                className={cn(
                  'absolute inset-x-2 bottom-1.5 h-[3px] rounded-full transition-colors',
                  isActive ? 'bg-marigold' : digit ? 'bg-ink/15' : 'bg-transparent',
                )}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
