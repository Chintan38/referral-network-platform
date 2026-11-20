'use client';

/* eslint-disable @next/next/no-img-element */
import { CARD_THEME_CATEGORIES, type CardThemeCategory, type CardThemeSummary } from '@rnp/shared';
import Link from 'next/link';
import { useState } from 'react';
import { CATEGORY_LABELS } from '@/components/card/theme-labels';
import { PublicShell } from '@/components/public-shell';
import { ErrorState, LoadingList } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { api } from '@/lib/api-client';
import { useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

/** Gallery of card themes with their previews. */
export default function ThemesPage() {
  const themes = useApi(
    () =>
      api.get<{ items: CardThemeSummary[] }>('/v1/public/card-themes', undefined, { auth: false }),
    [],
  );
  const [category, setCategory] = useState<CardThemeCategory | 'all'>('all');
  const items = (themes.data?.items ?? []).filter(
    (t) => category === 'all' || t.category === category,
  );
  return (
    <PublicShell>
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-5">
        <h1 className="text-2xl font-semibold sm:text-[28px]">Digital card themes</h1>
        <p className="mt-1 max-w-2xl text-muted">
          Pick a look for your digital visiting card. You can switch themes at any time; your
          details stay the same.
        </p>
        <div role="group" aria-label="Filter by category" className="mt-5 flex flex-wrap gap-2">
          {(['all', ...CARD_THEME_CATEGORIES] as const).map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
              className={cn(
                'h-9 rounded-full border px-4 text-sm font-medium',
                category === c ? 'border-brand bg-brand text-white' : 'border-line bg-surface',
              )}
            >
              {c === 'all' ? 'All' : CATEGORY_LABELS[c]}
            </button>
          ))}
        </div>
        <div className="mt-6">
          {themes.error ? (
            <ErrorState error={themes.error} onRetry={() => void themes.reload()} />
          ) : !themes.data ? (
            <LoadingList rows={3} />
          ) : (
            <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {items.map((t) => (
                <li key={t.key}>
                  <Link
                    href={`/themes/${t.key}`}
                    className="group block overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface"
                  >
                    <img
                      src={t.previewUrl}
                      alt=""
                      loading="lazy"
                      className="aspect-[9/16] w-full object-cover transition-transform group-hover:scale-[1.02]"
                    />
                    <div className="p-3">
                      <p className="flex flex-wrap items-center gap-1.5 font-medium">
                        {t.name}
                        {t.featured ? <Badge tone="brand">Featured</Badge> : null}
                        {t.tier === 'premium' ? <Badge tone="warning">Premium</Badge> : null}
                      </p>
                      <p className="mt-0.5 text-sm text-muted">{CATEGORY_LABELS[t.category]}</p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
    </PublicShell>
  );
}
