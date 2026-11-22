'use client';

import type { PublicAskView } from '@rnp/shared';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { PersonLine } from '@/components/network-bits';
import { AdSlot } from '@/components/ads/ad-slot';
import { Pagination } from '@/components/pagination';
import { PublicShell } from '@/components/public-shell';
import { EmptyState, ErrorState, LoadingList } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import { CategorySelect } from '@/components/network-bits';
import { UrgencyBadge } from '@/components/people-bits';
import { Badge } from '@/components/ui/badge';
import { ReportButton } from '@/components/report-button';
import { useLookups } from '@/lib/lookups';
import { daysFromNow, describeTarget } from '@/lib/network';
import type { Paginated } from '@/lib/types';
import { useApi } from '@/lib/use-api';

/** Public search of asks. Guests see what is needed; members also see who is asking. */
export default function AskSearchPage() {
  const { status } = useAuth();
  const { lookups } = useLookups();
  const [draft, setDraft] = useState('');
  const [q, setQ] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useApi(
    () =>
      api.get<Paginated<PublicAskView>>(
        '/v1/public/asks',
        { q, categoryId, page, pageSize: 20 },
        // Members see who is asking; guests call without a token.
        { auth: status === 'authenticated' },
      ),
    [q, categoryId, page, status],
  );

  function onSearch(event: FormEvent) {
    event.preventDefault();
    setQ(draft.trim());
    setPage(1);
  }

  return (
    <PublicShell>
      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-5 sm:py-12">
        <h1 className="text-[28px] font-semibold">Browse asks</h1>
        <p className="mt-1 text-muted">
          Open requests for introductions. If you know someone there, add them as a connection and
          you will be asked to help.
        </p>
        <form
          onSubmit={onSearch}
          role="search"
          className="mt-6 grid gap-2 sm:grid-cols-[1fr_14rem_auto]"
        >
          <label htmlFor="ask-search" className="sr-only">
            Search asks
          </label>
          <Input
            id="ask-search"
            placeholder="Company or keyword"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <CategorySelect
            aria-label="Business category"
            lookups={lookups}
            anyLabel="All categories"
            value={categoryId}
            onChange={(event) => {
              setCategoryId(event.target.value);
              setPage(1);
            }}
          />
          <Button type="submit">Search</Button>
        </form>
        {status !== 'authenticated' ? (
          <p className="mt-3 text-sm text-muted">
            <Link className="text-brand underline underline-offset-4" href="/login?next=/asks">
              Sign in
            </Link>{' '}
            to see who is asking.
          </p>
        ) : null}

        <div className="mt-6">
          {error ? (
            <ErrorState error={error} onRetry={() => void reload()} />
          ) : loading && !data ? (
            <LoadingList rows={4} />
          ) : data && data.items.length === 0 ? (
            <EmptyState
              title={q || categoryId ? 'No open asks match your search' : 'No open asks yet'}
            >
              Asks appear here when members make them public.
            </EmptyState>
          ) : (
            <ul className="space-y-3">
              {data?.items.map((ask) => (
                <li
                  key={ask.id}
                  className="rounded-[var(--radius-panel)] border border-line bg-surface p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h2 className="font-semibold">{describeTarget(ask)}</h2>
                    <span className="flex items-center gap-1">
                      <UrgencyBadge urgency={ask.urgency} />
                      {ask.boosted ? <Badge tone="brand">Boosted</Badge> : null}
                      {status === 'authenticated' ? (
                        <ReportButton targetType="ASK" targetId={ask.id} what="this ask" />
                      ) : null}
                    </span>
                  </div>
                  <p className="mt-2 whitespace-pre-line text-[15px]">{ask.purpose}</p>
                  <p className="mt-3 text-sm text-muted">
                    {ask.asker ? (
                      <>
                        Asked by <PersonLine person={ask.asker} />.{' '}
                      </>
                    ) : null}
                    Open until {daysFromNow(ask.expiresAt)}.
                  </p>
                </li>
              ))}
            </ul>
          )}
          <AdSlot placement="asks-search" className="my-6" />
          {data ? (
            <Pagination
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              onPage={setPage}
            />
          ) : null}
        </div>
      </main>
    </PublicShell>
  );
}
