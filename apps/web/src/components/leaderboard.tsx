'use client';

import type { BusinessGroupView, LeaderboardEntry } from '@rnp/shared';
import { useState } from 'react';
import { CitySelect } from './network-bits';
import { LevelBadge } from './points-bits';
import { ErrorState, LoadingList } from './states';
import { Select } from './ui/select';
import { api } from '@/lib/api-client';
import { useLookups } from '@/lib/lookups';
import { useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

const PERIODS = [
  { value: 'all', label: 'All time' },
  { value: 'month', label: 'This month' },
] as const;

/**
 * Top 10 members by points: overall or this month, by city or business group. Members can opt
 * out in Privacy settings. With `groupId` the board is fixed to that group (group spaces).
 */
export function Leaderboard({
  groupId: fixedGroupId,
  title = 'Top 10 connectors',
}: {
  groupId?: string;
  title?: string;
}) {
  const { lookups } = useLookups();
  const [period, setPeriod] = useState<'all' | 'month'>('all');
  const [cityId, setCityId] = useState('');
  const [chosenGroupId, setChosenGroupId] = useState('');
  const groupId = fixedGroupId ?? chosenGroupId;
  const groups = useApi(
    () =>
      fixedGroupId
        ? Promise.resolve({ items: [] as BusinessGroupView[] })
        : api.get<{ items: BusinessGroupView[] }>('/v1/master/groups', undefined, { auth: false }),
    [fixedGroupId],
  );
  const { data, error, loading, reload } = useApi(
    () =>
      api.get<{ items: LeaderboardEntry[] }>(
        '/v1/public/leaderboard',
        { period, cityId, groupId },
        { auth: false },
      ),
    [period, cityId, groupId],
  );

  return (
    <section aria-labelledby="leaderboard-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="leaderboard-title" className="text-xl font-semibold">
          {title}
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
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <CitySelect
          aria-label="City"
          lookups={lookups}
          anyLabel="All cities"
          value={cityId}
          onChange={(event) => setCityId(event.target.value)}
        />
        {fixedGroupId ? null : (
          <Select
            aria-label="Business group"
            value={chosenGroupId}
            onChange={(event) => setChosenGroupId(event.target.value)}
          >
            <option value="">All groups</option>
            {groups.data?.items.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>
        )}
      </div>
      <p className="mt-2 text-sm text-muted">
        Ranked by points: members earn points for every referral they share.
      </p>
      <div className="mt-4">
        {error ? (
          <ErrorState error={error} onRetry={() => void reload()} />
        ) : loading && !data ? (
          <LoadingList rows={3} />
        ) : data && data.items.length === 0 ? (
          <p className="rounded-[var(--radius-panel)] border border-dashed border-line bg-surface px-4 py-6 text-center text-muted">
            No points earned yet{period === 'month' ? ' this month' : ''}. Be the first.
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
                  <span className="mt-0.5 block">
                    <LevelBadge level={entry.level} />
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
