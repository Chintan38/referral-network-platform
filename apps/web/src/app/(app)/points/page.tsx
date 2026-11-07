'use client';

import {
  ACHIEVEMENT_INFO,
  ACHIEVEMENTS,
  LEVEL_LABELS,
  POINT_RULE_LABELS,
  type MyPoints,
  type PointsEntryView,
} from '@rnp/shared';
import Link from 'next/link';
import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { Pagination } from '@/components/pagination';
import { LevelBadge } from '@/components/points-bits';
import { EmptyState, ErrorState, LoadingList, Panel } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { api } from '@/lib/api-client';
import { formatDate } from '@/lib/network';
import type { Paginated } from '@/lib/types';
import { useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

const HOW_TO_EARN: Partial<Record<keyof typeof POINT_RULE_LABELS, { text: string; href: string }>> =
  {
    INTRO_ACCEPTED: { text: 'Answer introduction requests', href: '/requests' },
    INTRO_GIVEN: { text: 'Record the outcome in your chats', href: '/chats' },
    BUSINESS_CLOSED: { text: 'Add more connections people ask for', href: '/connections/new' },
    TESTIMONIAL_RECEIVED: { text: 'Approve testimonials about you', href: '/testimonials' },
    PROFILE_COMPLETE: { text: 'Add your photo, role, city and company', href: '/settings/profile' },
    MONTHLY_STREAK: { text: 'Help at least once every month', href: '/requests' },
  };

function Summary({ data }: { data: MyPoints }) {
  const progress = data.nextLevel
    ? Math.min(100, Math.round((data.points / data.nextLevel.points) * 100))
    : 100;
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
      <Panel>
        <div className="flex flex-wrap items-baseline gap-3">
          <p className="text-4xl font-semibold">{data.points}</p>
          <p className="text-muted">points</p>
          <LevelBadge level={data.level} className="text-sm" />
        </div>
        <p className="mt-1 text-sm text-muted">
          {data.monthlyPoints} this month
          {data.rankInCity ? ` · rank ${data.rankInCity} in your city` : ''}
        </p>
        <div className="mt-4">
          <div
            className="h-2.5 overflow-hidden rounded-full bg-line/60"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
            aria-label="Progress to the next level"
          >
            <div className="h-full rounded-full bg-brand" style={{ width: `${progress}%` }} />
          </div>
          <p className="mt-1.5 text-sm text-muted">
            {data.nextLevel
              ? `${data.nextLevel.points - data.points} more points to ${LEVEL_LABELS[data.nextLevel.level]}`
              : 'You reached the top level.'}
          </p>
        </div>
      </Panel>
      <Panel>
        <h2 className="mb-3 font-semibold">Badges</h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {ACHIEVEMENTS.map((a) => {
            const earned = data.achievements.includes(a);
            return (
              <li
                key={a}
                className={cn(
                  'rounded-[var(--radius-control)] border px-3 py-2',
                  earned ? 'border-brand bg-brand/5' : 'border-line text-muted',
                )}
              >
                <p className="text-sm font-medium">
                  {ACHIEVEMENT_INFO[a].label}
                  {earned ? <span className="sr-only"> (earned)</span> : null}
                </p>
                <p className="text-xs">{ACHIEVEMENT_INFO[a].description}</p>
              </li>
            );
          })}
        </ul>
      </Panel>
    </div>
  );
}

function ByActivity({ data }: { data: MyPoints }) {
  const positive = data.byRule.filter((r) => r.points > 0);
  const total = positive.reduce((sum, r) => sum + r.points, 0);
  if (total === 0) return null;
  return (
    <Panel>
      <h2 className="mb-3 font-semibold">Points by activity</h2>
      <ul className="space-y-2">
        {positive
          .sort((a, b) => b.points - a.points)
          .map((r) => (
            <li key={r.rule}>
              <div className="flex justify-between text-sm">
                <span>{POINT_RULE_LABELS[r.rule]}</span>
                <span className="font-medium">{r.points}</span>
              </div>
              <div
                className="mt-1 h-1.5 overflow-hidden rounded-full bg-line/60"
                aria-hidden="true"
              >
                <div
                  className="h-full rounded-full bg-brand"
                  style={{ width: `${Math.round((r.points / total) * 100)}%` }}
                />
              </div>
            </li>
          ))}
      </ul>
    </Panel>
  );
}

function HowToEarn({ data }: { data: MyPoints }) {
  return (
    <Panel>
      <h2 className="mb-3 font-semibold">How to earn more</h2>
      <ul className="space-y-2">
        {data.rules
          .filter((r) => r.points > 0 && HOW_TO_EARN[r.rule])
          .map((r) => (
            <li key={r.rule} className="flex items-start justify-between gap-3 text-[15px]">
              <span>
                <Link
                  className="underline-offset-4 hover:underline"
                  href={HOW_TO_EARN[r.rule]!.href}
                >
                  {HOW_TO_EARN[r.rule]!.text}
                </Link>
                <span className="block text-sm text-muted">{POINT_RULE_LABELS[r.rule]}</span>
              </span>
              <Badge tone="brand">+{r.points}</Badge>
            </li>
          ))}
      </ul>
      <p className="mt-3 text-sm text-muted">
        Introductions earn points only when both members confirm them. Points from the same member
        are limited each month.
      </p>
    </Panel>
  );
}

function History() {
  const [page, setPage] = useState(1);
  const { data, error, reload } = useApi(
    () => api.get<Paginated<PointsEntryView>>('/v1/points/history', { page, pageSize: 20 }),
    [page],
  );
  if (error) return <ErrorState error={error} onRetry={() => void reload()} />;
  if (!data) return <LoadingList rows={3} />;
  if (data.items.length === 0) {
    return (
      <EmptyState title="No points yet">
        Accept an introduction request or complete your profile to earn your first points.
      </EmptyState>
    );
  }
  return (
    <>
      <ul className="divide-y divide-line rounded-[var(--radius-panel)] border border-line bg-surface">
        {data.items.map((entry) => (
          <li key={entry.id} className="flex items-start justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className={cn('text-[15px]', entry.reversed && 'line-through')}>
                {POINT_RULE_LABELS[entry.rule]}
              </p>
              <p className="text-sm text-muted">
                {formatDate(entry.createdAt)}
                {entry.counterpart ? ` · with ${entry.counterpart.name}` : ''}
                {entry.reversed ? ' · reversed' : ''}
              </p>
              {entry.note ? <p className="text-sm text-muted">{entry.note}</p> : null}
            </div>
            <span
              className={cn(
                'shrink-0 font-semibold',
                entry.points > 0 ? 'text-success' : entry.points < 0 ? 'text-danger' : 'text-muted',
              )}
            >
              {entry.points > 0 ? `+${entry.points}` : entry.points}
            </span>
          </li>
        ))}
      </ul>
      <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
    </>
  );
}

/** My points: total and monthly, level progress, badges, history and how to earn more. */
export default function PointsPage() {
  const { data, error, reload } = useApi(() => api.get<MyPoints>('/v1/points/me'), []);
  return (
    <>
      <PageHeader
        title="My points"
        description="The platform is free. Members earn points for every referral they share."
      />
      {error ? (
        <ErrorState error={error} onRetry={() => void reload()} />
      ) : !data ? (
        <LoadingList rows={3} />
      ) : (
        <div className="space-y-6">
          <Summary data={data} />
          <div className="grid gap-4 lg:grid-cols-2">
            <HowToEarn data={data} />
            <ByActivity data={data} />
          </div>
          <section aria-labelledby="history-title">
            <h2 id="history-title" className="mb-3 font-semibold">
              History
            </h2>
            <History />
          </section>
        </div>
      )}
    </>
  );
}
