'use client';

import type { MemberSearchResult } from '@rnp/shared';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { CategorySelect, CitySelect } from '@/components/network-bits';
import { PageHeader } from '@/components/page-header';
import { Pagination } from '@/components/pagination';
import { MemberCardView } from '@/components/people-bits';
import { EmptyState, ErrorState, LoadingList } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api-client';
import { useLookups } from '@/lib/lookups';
import { useApi } from '@/lib/use-api';

const PAGE_SIZE = 20;

/** The member directory: find members by name, company, business category and city. */
function FindMembers() {
  const router = useRouter();
  const params = useSearchParams();
  const { lookups } = useLookups();
  const q = params.get('q') ?? '';
  const categoryId = params.get('categoryId') ?? '';
  const cityId = params.get('cityId') ?? '';
  const page = Number(params.get('page') ?? '1') || 1;
  const [draft, setDraft] = useState(q);

  const { data, error, loading, reload } = useApi(
    () =>
      api.get<MemberSearchResult>('/v1/people', {
        q,
        categoryId,
        cityId,
        page,
        pageSize: PAGE_SIZE,
      }),
    [q, categoryId, cityId, page],
  );

  function go(next: Record<string, string | number>) {
    const search = new URLSearchParams();
    const merged = { q, categoryId, cityId, page: 1, ...next };
    for (const [key, value] of Object.entries(merged)) {
      if (value !== '' && !(key === 'page' && value === 1)) search.set(key, String(value));
    }
    router.replace(`/people${search.size ? `?${search}` : ''}`);
  }

  function onSearch(event: FormEvent) {
    event.preventDefault();
    go({ q: draft.trim() });
  }

  const categoryName = lookups?.businessCategories.find((c) => c.id === categoryId)?.name;

  return (
    <>
      <PageHeader
        title="Find members"
        description="Search members by name, company, business category or city. Open a profile to see their points and business, and send a connection request."
      />
      <form
        onSubmit={onSearch}
        role="search"
        className="mb-6 grid gap-3 sm:grid-cols-[1fr_14rem_12rem_auto] sm:items-end"
      >
        <div className="space-y-1.5">
          <Label htmlFor="member-q">Name or company</Label>
          <Input
            id="member-q"
            placeholder="Asha, Patel Pharma…"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="member-category">Business category</Label>
          <CategorySelect
            id="member-category"
            lookups={lookups}
            anyLabel="All categories"
            value={categoryId}
            onChange={(event) => go({ q: draft.trim(), categoryId: event.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="member-city">City</Label>
          <CitySelect
            id="member-city"
            lookups={lookups}
            anyLabel="All cities"
            value={cityId}
            onChange={(event) => go({ q: draft.trim(), cityId: event.target.value })}
          />
        </div>
        <Button type="submit">Search</Button>
      </form>

      {categoryId &&
      data &&
      data.connectionsInCategory !== null &&
      data.connectionsInCategory > 0 ? (
        <Alert tone="info" className="mb-4">
          {data.connectionsInCategory}{' '}
          {data.connectionsInCategory === 1 ? 'member knows' : 'members know'} someone in{' '}
          {categoryName ?? 'this category'}. Who they know stays private.{' '}
          <Link
            className="font-medium underline underline-offset-4"
            href={`/my-asks/new?categoryId=${categoryId}${cityId ? `&cityId=${cityId}` : ''}`}
          >
            Post an ask
          </Link>{' '}
          and they are asked to introduce you.
        </Alert>
      ) : null}

      {error ? (
        <ErrorState error={error} onRetry={() => void reload()} />
      ) : loading && !data ? (
        <LoadingList rows={4} />
      ) : data && data.items.length === 0 ? (
        <EmptyState title="No members found">
          {categoryId
            ? 'Nobody lists this category yet. Try another category or city.'
            : 'Try a different name, company or city.'}
        </EmptyState>
      ) : (
        <ul className="space-y-3" aria-busy={loading}>
          {data?.items.map((member) => (
            <li key={member.userId}>
              <MemberCardView
                member={member}
                action={
                  <Button asChild variant="outline" size="sm">
                    <Link href={`/people/${member.userId}`}>View profile</Link>
                  </Button>
                }
              />
            </li>
          ))}
        </ul>
      )}
      {data ? (
        <Pagination
          page={data.page}
          pageSize={data.pageSize}
          total={data.total}
          onPage={(next) => go({ q, page: next })}
        />
      ) : null}
    </>
  );
}

export default function FindMembersPage() {
  return (
    <Suspense fallback={<LoadingList rows={4} />}>
      <FindMembers />
    </Suspense>
  );
}
