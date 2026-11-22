'use client';

/* eslint-disable @next/next/no-img-element */
import type { ServedAd } from '@rnp/shared';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';

/**
 * Sponsored content for a placement. Renders nothing when the ads module is off, the
 * placement is switched off, or no ad matches the viewer.
 */
export function AdSlot({ placement, className }: { placement: string; className?: string }) {
  const { status } = useAuth();
  const [ads, setAds] = useState<ServedAd[]>([]);
  useEffect(() => {
    if (status === 'loading') return;
    let cancelled = false;
    api
      .get<{ items: ServedAd[] }>(
        '/v1/public/ads',
        { placement },
        { auth: status === 'authenticated' },
      )
      .then((r) => {
        if (!cancelled) setAds(r.items);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [placement, status]);

  if (ads.length === 0) return null;
  return (
    <aside aria-label="Sponsored" className={cn('space-y-2', className)} data-print-hide>
      {ads.map((ad) => (
        <a
          key={ad.id}
          href={ad.clickUrl}
          target="_blank"
          rel="sponsored noopener"
          className="flex gap-3 rounded-[var(--radius-panel)] border border-line bg-surface p-3 hover:bg-accent"
        >
          {ad.imageUrl ? (
            <img src={ad.imageUrl} alt="" className="size-16 shrink-0 rounded object-cover" />
          ) : null}
          <span className="min-w-0 flex-1">
            <span className="block text-xs text-muted">Sponsored · {ad.advertiser}</span>
            <span className="block font-medium">{ad.title}</span>
            {ad.body ? <span className="block text-sm text-muted">{ad.body}</span> : null}
            <span className="mt-1 inline-block text-sm font-medium text-brand">
              {ad.ctaLabel} →
            </span>
          </span>
        </a>
      ))}
    </aside>
  );
}
