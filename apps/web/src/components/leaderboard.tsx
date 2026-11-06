'use client';

import type { LeaderboardEntry } from '@rnp/shared';
import { useState } from 'react';
import { ErrorState, LoadingList } from './states';
import { api } from '@/lib/api-client';
import { useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

const PERIODS = [
  { value: 'all', label: 'All time' },
  { value: 'month', label: 'This month' },
] as const;

/** Top 10 members by points. Members can opt out in Privacy settings. */
export function Leaderboard() {
  const [period, setPeriod] = useState<'all' | 'month'>('all');
  const { data, error, loading, reload } = useApi(
    () =>
      api.get<{ items: LeaderboardEntry[] }>('/v1/public/leaderboard', { period }, { auth: false }),
    [period],
  );

  return (
    <section aria-labelledby="leaderboard-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="leaderboard-title" className="text-xl font-semibold">
          Top 10 connectors
        </h2>
        <div
          role="tablist"
          aria-label="Period"
          className="flex rounded-[var(--radius-control)] border border-line bg-surface p-0.5"
        >
          {PERIODS.map((p) => (
            <button
              key={p.value}
              type="button"
              role="tab"
              aria-selected={period === p.value}
              className={cn(
                'rounded-[calc(var(--radius-control)-2px)] px-3 py-1 text-sm',
                period === p.value ? 'bg-brand text-brand-ink' : 'hover:bg-accent',
              )}
              onClick={() => setPeriod(p.value)}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-sm text-muted">
        Ranked by points: members earn points for every referral they share.
      </p>
      <div className="mt-4">
        {error ? (
          <ErrorState error={error} onRetry={() => void reload()} />
        ) : loading && !data ? (
          <LoadingList rows={3} />
        ) : data && data.items.length === 0 ? (
          <p className="rounded-[var(--radius-panel)] border border-dashed border-line bg-surface px-4 py-6 text-center text-muted">
            No points earned yet {period === 'month' ? 'this month' : ''}. Be the first.
          </p>
        ) : (
          <ol className="divide-y divide-line rounded-[var(--radius-panel)] border border-line bg-surface">
            {data?.items.map((entry) => (
              <li key={entry.person.userId} className="flex items-center gap-3 px-4 py-3">
                <span
                  className={cn(
                    'flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold',
                    entry.rank <= 3 ? 'bg-marigold text-ink' : 'bg-line/60',
                  )}
                  aria-label={`Rank ${entry.rank}`}
                >
                  {entry.rank}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{entry.person.name}</p>
                  <p className="truncate text-sm text-muted">
                    {[entry.person.designation, entry.person.companyName, entry.person.cityName]
                      .filter(Boolean)
                      .join(' · ') || 'Member'}
                  </p>
                </div>
                <span className="shrink-0 text-right text-sm">
                  <span className="font-semibold">{entry.points}</span> points
                  <span className="block text-xs text-muted">
                    {entry.introductions} {entry.introductions === 1 ? 'referral' : 'referrals'}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
