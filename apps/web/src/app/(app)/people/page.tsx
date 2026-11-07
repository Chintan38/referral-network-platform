'use client';

import { LEVEL_LABELS, LEVELS, type BusinessGroupView, type MemberSearchResult } from '@rnp/shared';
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
import { Select } from '@/components/ui/select';
import { api } from '@/lib/api-client';
import { useLookups } from '@/lib/lookups';
import { useApi } from '@/lib/use-api';

const PAGE_SIZE = 20;

/**
 * The member directory: find members by name, company, business category, city, business
 * group and chapter, industry, level and points.
 */
function FindMembers() {
  const router = useRouter();
  const params = useSearchParams();
  const { lookups } = useLookups();
  const q = params.get('q') ?? '';
  const categoryId = params.get('categoryId') ?? '';
  const cityId = params.get('cityId') ?? '';
  const groupId = params.get('groupId') ?? '';
  const chapterId = params.get('chapterId') ?? '';
  const industryId = params.get('industryId') ?? '';
  const level = params.get('level') ?? '';
  const minPoints = params.get('minPoints') ?? '';
  const page = Number(params.get('page') ?? '1') || 1;
  const [draft, setDraft] = useState(q);
  const [pointsDraft, setPointsDraft] = useState(minPoints);
  const filters = { q, categoryId, cityId, groupId, chapterId, industryId, level, minPoints };

  const groups = useApi(
    () => api.get<{ items: BusinessGroupView[] }>('/v1/master/groups', undefined, { auth: false }),
    [],
  );
  const { data, error, loading, reload } = useApi(
    () => api.get<MemberSearchResult>('/v1/people', { ...filters, page, pageSize: PAGE_SIZE }),
    [q, categoryId, cityId, groupId, chapterId, industryId, level, minPoints, page],
  );
  const chapters = (groups.data?.items.find((g) => g.id === groupId)?.cities ?? []).flatMap((c) =>
    c.chapters.map((chapter) => ({ ...chapter, cityName: c.city.name })),
  );

  function go(next: Record<string, string | number>) {
    const search = new URLSearchParams();
    const merged = { ...filters, q: draft.trim(), minPoints: pointsDraft.trim(), page: 1, ...next };
    for (const [key, value] of Object.entries(merged)) {
      if (value !== '' && !(key === 'page' && value === 1)) search.set(key, String(value));
    }
    router.replace(`/people${search.size ? `?${search}` : ''}`);
  }

  function onSearch(event: FormEvent) {
    event.preventDefault();
    go({});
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
            onChange={(event) => go({ categoryId: event.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="member-city">City</Label>
          <CitySelect
            id="member-city"
            lookups={lookups}
            anyLabel="All cities"
            value={cityId}
            onChange={(event) => go({ cityId: event.target.value })}
          />
        </div>
        <Button type="submit">Search</Button>
        <details
          className="sm:col-span-4"
          open={Boolean(groupId || industryId || level || minPoints)}
        >
          <summary className="cursor-pointer text-sm font-medium text-brand">More filters</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-5">
            <div className="space-y-1.5">
              <Label htmlFor="member-group">Business group</Label>
              <Select
                id="member-group"
                value={groupId}
                onChange={(event) => go({ groupId: event.target.value, chapterId: '' })}
              >
                <option value="">Any group</option>
                {groups.data?.items.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="member-chapter">Chapter</Label>
              <Select
                id="member-chapter"
                value={chapterId}
                disabled={!groupId || chapters.length === 0}
                onChange={(event) => go({ chapterId: event.target.value })}
              >
                <option value="">Any chapter</option>
                {chapters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}, {c.cityName}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="member-industry">Industry</Label>
              <Select
                id="member-industry"
                value={industryId}
                disabled={!lookups}
                onChange={(event) => go({ industryId: event.target.value })}
              >
                <option value="">Any industry</option>
                {lookups?.industries.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="member-level">Level</Label>
              <Select
                id="member-level"
                value={level}
                onChange={(event) => go({ level: event.target.value })}
              >
                <option value="">Any level</option>
                {LEVELS.map((l) => (
                  <option key={l} value={l}>
                    {LEVEL_LABELS[l]} or above
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="member-points">At least points</Label>
              <Input
                id="member-points"
                type="number"
                inputMode="numeric"
                min={0}
                value={pointsDraft}
                onChange={(event) => setPointsDraft(event.target.value)}
                onBlur={() => go({})}
              />
            </div>
          </div>
        </details>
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
          onPage={(next) => go({ page: next })}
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
