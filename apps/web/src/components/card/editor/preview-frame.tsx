'use client';

import type { CardTheme, PublicCardView } from '@rnp/shared';
import { Monitor, Smartphone } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CardRenderer } from '../card-renderer';
import { cn } from '@/lib/utils';

const DEVICES = {
  mobile: { width: 390, height: 760, label: 'Phone' },
  desktop: { width: 1180, height: 760, label: 'Desktop' },
} as const;

type Device = keyof typeof DEVICES;

/**
 * Live preview of a card with a theme, as a phone or a desktop screen. The desktop screen is
 * drawn at full size and scaled down to fit, so layouts switch exactly as they would.
 */
export function PreviewFrame({
  view,
  theme,
  className,
}: {
  view: PublicCardView;
  theme: CardTheme;
  className?: string;
}) {
  const [device, setDevice] = useState<Device>('mobile');
  const host = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(400);
  useEffect(() => {
    const el = host.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setAvailable(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const size = DEVICES[device];
  const scale = Math.min(1, available / size.width);

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      <div role="group" aria-label="Preview size" className="flex justify-center gap-1">
        {(Object.keys(DEVICES) as Device[]).map((d) => {
          const Icon = d === 'mobile' ? Smartphone : Monitor;
          return (
            <button
              key={d}
              type="button"
              aria-pressed={device === d}
              onClick={() => setDevice(d)}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium',
                device === d ? 'border-brand bg-brand text-white' : 'border-line bg-surface',
              )}
            >
              <Icon className="size-4" aria-hidden="true" />
              {DEVICES[d].label}
            </button>
          );
        })}
      </div>
      <div ref={host} className="flex w-full justify-center">
        <div
          style={{ width: size.width * scale, height: size.height * scale }}
          className="overflow-hidden rounded-[20px] border-4 border-ink/80 bg-ink/80 shadow-lg"
        >
          <div
            style={{
              width: size.width,
              height: size.height,
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
            }}
            className="overflow-y-auto overflow-x-hidden bg-white"
            // A transform makes this the containing block for the card's fixed layers.
          >
            <CardRenderer
              view={{ ...view, theme }}
              interactive={false}
              embeddedHeight={size.height}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
