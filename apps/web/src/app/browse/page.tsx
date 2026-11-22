'use client';

import type { BrowseItem, BrowseResult } from '@rnp/shared';
import { Building2, Handshake, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { CategorySelect } from '@/components/network-bits';
import { AdSlot } from '@/components/ads/ad-slot';
import { Pagination } from '@/components/pagination';
import { PublicShell } from '@/components/public-shell';
import { EmptyState, ErrorState, LoadingList } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import { useLookups } from '@/lib/lookups';
import { useApi } from '@/lib/use-api';

/** Opens an app page; guests sign in first and come back to it. */
function appHref(path: string, signedIn: boolean): string {
  return signedIn ? path : `/login?next=${encodeURIComponent(path)}`;
}

function Result({ item, signedIn }: { item: BrowseItem; signedIn: boolean }) {
  if (item.kind === 'MEMBER') {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-panel)] border border-line bg-surface p-4">
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-medium">
            <UserRound className="size-4 text-muted" aria-hidden="true" />
            {item.name}
            <Badge tone="brand">Member</Badge>
          </p>
          {item.companyName ? (
            <p className="mt-0.5 text-[15px] text-muted">{item.companyName}</p>
          ) : null}
          {item.categories.length > 0 ? (
            <p className="mt-2 flex flex-wrap gap-1.5">
              {item.categories.map((c) => (
                <Badge key={c}>{c}</Badge>
              ))}
            </p>
          ) : null}
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href={appHref(`/people/${item.userId}`, signedIn)}>
            {signedIn ? 'View profile' : 'Sign in to connect'}
          </Link>
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-panel)] border border-line bg-surface p-4">
      <div className="min-w-0">
        <p className="font-medium">{item.name}</p>
        <p className="mt-0.5 flex items-center gap-1.5 text-[15px] text-muted">
          <Building2 className="size-4" aria-hidden="true" />
          {item.companyName}
        </p>
        {item.category ? (
          <p className="mt-2">
            <Badge>{item.category}</Badge>
          </p>
        ) : null}
      </div>
      <Button asChild size="sm">
        <Link href={appHref(`/browse/contacts/${item.id}`, signedIn)}>
          <Handshake aria-hidden="true" /> Get connected through {item.via.name}
        </Link>
      </Button>
    </div>
  );
}

/**
 * Public Browse page: find members, and people that members know and listed with their
 * consent. Shows only name, company and business category.
 */
export default function BrowsePage() {
  const { status } = useAuth();
  const { lookups } = useLookups();
  const signedIn = status === 'authenticated';
  const [draft, setDraft] = useState('');
  const [q, setQ] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [page, setPage] = useState(1);
  const searching = q.length >= 2 || Boolean(categoryId);
  const { data, error, loading, reload } = useApi(
    () =>
      searching
        ? api.get<BrowseResult>(
            '/v1/public/browse',
            { q, categoryId, page, pageSize: 20 },
            { auth: false },
          )
        : Promise.resolve(null),
    [q, categoryId, page],
  );

  function onSearch(event: FormEvent) {
    event.preventDefault();
    setQ(draft.trim());
    setPage(1);
  }

  return (
    <PublicShell>
      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-5 sm:py-12">
        <h1 className="text-[28px] font-semibold">Browse people</h1>
        <p className="mt-1 text-muted">
          Find the right person through our members&apos; networks. Search by name, company or
          business category. If a member knows the person, ask that member to introduce you.
        </p>
        <form
          onSubmit={onSearch}
          role="search"
          className="mt-6 grid gap-2 sm:grid-cols-[1fr_14rem_auto]"
        >
          <label htmlFor="browse-q" className="sr-only">
            Name or company
          </label>
          <Input
            id="browse-q"
            placeholder="Name or company, for example L&T"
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
              setQ(draft.trim());
              setPage(1);
            }}
          />
          <Button type="submit">Search</Button>
        </form>

        <div className="mt-6">
          {!searching ? (
            <EmptyState title="Search to see people">
              Type at least 2 letters of a name or company, or choose a business category.
            </EmptyState>
          ) : error ? (
            <ErrorState error={error} onRetry={() => void reload()} />
          ) : loading && !data ? (
            <LoadingList rows={4} />
          ) : data && data.items.length === 0 ? (
            <EmptyState
              title="Nobody found yet"
              action={
                <Button asChild>
                  <Link href="/">Ask the Magic Ask box</Link>
                </Button>
              }
            >
              Members may still know someone there privately. Post an ask and they will be asked to
              help.
            </EmptyState>
          ) : (
            <ul className="space-y-3">
              {data?.items.map((item) => (
                <li key={item.kind === 'MEMBER' ? item.userId : item.id}>
                  <Result item={item} signedIn={signedIn} />
                </li>
              ))}
            </ul>
          )}
          <AdSlot placement="browse" className="my-6" />
          {data ? (
            <Pagination
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              onPage={setPage}
            />
          ) : null}
        </div>
        {!signedIn ? (
          <p className="mt-6 text-sm text-muted">
            Joining is free.{' '}
            <Link className="text-brand underline underline-offset-4" href="/login?next=/browse">
              Sign in or register
            </Link>{' '}
            to connect with members and exchange business referrals.
          </p>
        ) : null}
      </main>
    </PublicShell>
  );
}
