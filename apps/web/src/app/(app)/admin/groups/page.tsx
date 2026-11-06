'use client';

import {
  MEMBERSHIP_STATUSES,
  type BusinessGroupView,
  type MembershipStatusValue,
  type MyMembership,
} from '@rnp/shared';
import { BadgeCheck, X } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { CitySelect } from '@/components/network-bits';
import { PageHeader } from '@/components/page-header';
import { Pagination } from '@/components/pagination';
import { ImageUploadButtons, Logo } from '@/components/people-bits';
import { RequirePermission } from '@/components/require-permission';
import { EmptyState, ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api-client';
import { forgetLookups, useLookups } from '@/lib/lookups';
import { formatDate } from '@/lib/network';
import type { Paginated } from '@/lib/types';
import { errorMessage, useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

type MembershipForReview = MyMembership & {
  userId: string;
  memberName: string | null;
  memberEmail: string | null;
};

const STATUS_LABEL: Record<MembershipStatusValue, string> = {
  PENDING: 'Waiting',
  VERIFIED: 'Verified',
  REJECTED: 'Rejected',
};

/** Membership requests: Admins and Super Admins verify or reject them. */
function Verifications() {
  const [status, setStatus] = useState<MembershipStatusValue>('PENDING');
  const [page, setPage] = useState(1);
  const { data, error, reload } = useApi(
    () =>
      api.get<Paginated<MembershipForReview>>('/v1/admin/master/memberships', {
        status,
        page,
        pageSize: 20,
      }),
    [status, page],
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function review(id: string, decision: 'verify' | 'reject') {
    setBusy(id);
    setActionError(null);
    try {
      await api.post(`/v1/admin/master/memberships/${id}/${decision}`, {});
      await reload();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Show memberships">
        {MEMBERSHIP_STATUSES.map((s) => (
          <Button
            key={s}
            size="sm"
            variant={status === s ? 'default' : 'outline'}
            aria-pressed={status === s}
            onClick={() => {
              setStatus(s);
              setPage(1);
            }}
          >
            {STATUS_LABEL[s]}
          </Button>
        ))}
      </div>
      {actionError ? (
        <Alert tone="danger" className="mb-4">
          {actionError}
        </Alert>
      ) : null}
      {error ? (
        <ErrorState error={error} onRetry={() => void reload()} />
      ) : !data ? (
        <LoadingList rows={3} />
      ) : data.items.length === 0 ? (
        <EmptyState title={status === 'PENDING' ? 'Nothing to verify' : 'No memberships here'}>
          {status === 'PENDING'
            ? 'New membership requests from members appear here.'
            : 'Try another filter.'}
        </EmptyState>
      ) : (
        <ul className="space-y-3">
          {data.items.map((m) => (
            <li
              key={m.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-panel)] border border-line bg-surface p-4"
            >
              <div className="min-w-0">
                <p>
                  <Link
                    href={`/people/${m.userId}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {m.memberName ?? 'Member without a name'}
                  </Link>{' '}
                  <span className="text-muted">{m.memberEmail}</span>
                </p>
                <p className="mt-1 text-[15px]">
                  <span className="font-medium">{m.groupName}</span>
                  {m.chapterName ? ` · ${m.chapterName}` : ''}
                  {m.cityName ? `, ${m.cityName}` : ''}
                </p>
                <p className="mt-1 text-sm text-muted">
                  {[
                    m.memberNumber ? `Member ID ${m.memberNumber}` : null,
                    m.joinYear ? `Joined ${m.joinYear}` : null,
                    `Requested ${formatDate(m.createdAt)}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {m.status !== 'VERIFIED' ? (
                  <Button
                    size="sm"
                    disabled={busy === m.id}
                    onClick={() => void review(m.id, 'verify')}
                  >
                    <BadgeCheck aria-hidden="true" /> Verify
                  </Button>
                ) : (
                  <Badge tone="success">Verified</Badge>
                )}
                {m.status !== 'REJECTED' ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy === m.id}
                    onClick={() => void review(m.id, 'reject')}
                  >
                    <X aria-hidden="true" /> Reject
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {data ? (
        <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
      ) : null}
    </>
  );
}

function GroupCard({
  group,
  onChanged,
}: {
  group: BusinessGroupView;
  onChanged: () => Promise<void>;
}) {
  const { lookups } = useLookups();
  const [cityId, setCityId] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function addChapter(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post(`/v1/admin/master/groups/${group.id}/chapters`, {
        cityId,
        name: name.trim(),
      });
      setName('');
      await onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const chapters = group.cities.flatMap((c) =>
    c.chapters.map((chapter) => ({ ...chapter, cityName: c.city.name })),
  );
  return (
    <Panel>
      <div className="flex flex-wrap items-start gap-4">
        <Logo name={group.name} url={group.logoUrl} className="size-16" />
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold">{group.name}</h3>
          <p className="text-sm text-muted">
            {chapters.length === 0
              ? 'No chapters yet'
              : `${chapters.length} ${chapters.length === 1 ? 'chapter' : 'chapters'}`}
          </p>
          <div className="mt-2">
            <ImageUploadButtons
              label="logo"
              hasImage={Boolean(group.logoUrl)}
              onUpload={async (file) => {
                await api.upload(`/v1/admin/master/groups/${group.id}/logo`, file, file.name);
                await onChanged();
              }}
              onRemove={async () => {
                await api.delete(`/v1/admin/master/groups/${group.id}/logo`);
                await onChanged();
              }}
            />
          </div>
        </div>
      </div>
      {chapters.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {chapters.map((c) => (
            <li key={c.id}>
              <Badge>
                {c.name}, {c.cityName}
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}
      <form
        onSubmit={addChapter}
        className="mt-4 grid gap-2 sm:grid-cols-[12rem_1fr_auto] sm:items-end"
      >
        <div className="space-y-1.5">
          <Label htmlFor={`city-${group.id}`}>City</Label>
          <CitySelect
            id={`city-${group.id}`}
            lookups={lookups}
            anyLabel="Choose a city"
            value={cityId}
            onChange={(event) => setCityId(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`chapter-${group.id}`}>New chapter</Label>
          <Input
            id={`chapter-${group.id}`}
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <Button
          type="submit"
          variant="outline"
          disabled={busy || !cityId || name.trim().length < 2}
        >
          Add chapter
        </Button>
      </form>
      {error ? (
        <Alert tone="danger" className="mt-3">
          {error}
        </Alert>
      ) : null}
    </Panel>
  );
}

function Groups() {
  const { data, error, reload } = useApi(
    () => api.get<{ items: BusinessGroupView[] }>('/v1/master/groups'),
    [],
  );
  const [name, setName] = useState('');
  const [website, setWebsite] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  async function add(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setActionError(null);
    try {
      await api.post('/v1/admin/master/groups', {
        name: name.trim(),
        website: website.trim() || undefined,
      });
      setName('');
      setWebsite('');
      await reload();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Panel>
        <h3 className="mb-3 font-semibold">Add a group</h3>
        <form onSubmit={add} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="group-name">Name</Label>
            <Input
              id="group-name"
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="group-website">Website (optional)</Label>
            <Input
              id="group-website"
              type="url"
              placeholder="https://"
              value={website}
              onChange={(event) => setWebsite(event.target.value)}
            />
          </div>
          <Button type="submit" disabled={busy || name.trim().length < 2}>
            Add group
          </Button>
        </form>
        {actionError ? (
          <Alert tone="danger" className="mt-3">
            {actionError}
          </Alert>
        ) : null}
      </Panel>
      {error ? (
        <ErrorState error={error} onRetry={() => void reload()} />
      ) : !data ? (
        <LoadingList rows={3} />
      ) : (
        data.items.map((group) => <GroupCard key={group.id} group={group} onChanged={reload} />)
      )}
    </div>
  );
}

function Categories() {
  const { lookups } = useLookups();
  const [added, setAdded] = useState<Array<{ id: string; name: string }>>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  async function add(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const category = await api.post<{ id: string; name: string }>('/v1/admin/master/categories', {
        name: name.trim(),
      });
      setAdded((current) => [...current, category]);
      setName('');
      setMessage({ tone: 'success', text: `${category.name} added.` });
      // Pages opened next load the list with the new category.
      forgetLookups();
    } catch (err) {
      setMessage({ tone: 'danger', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const all = [...(lookups?.businessCategories ?? []), ...added].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  return (
    <Panel>
      <p className="mb-3 text-sm text-muted">
        Members choose these on their profile, on connections and when posting an ask.
      </p>
      <ul className="mb-4 flex flex-wrap gap-1.5">
        {all.map((c) => (
          <li key={c.id}>
            <Badge>{c.name}</Badge>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <div className="space-y-1.5">
          <Label htmlFor="category-name">New category</Label>
          <Input
            id="category-name"
            maxLength={80}
            placeholder="Dental Clinics"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <Button type="submit" disabled={busy || name.trim().length < 2}>
          Add category
        </Button>
      </form>
      {message ? (
        <Alert tone={message.tone} className="mt-3">
          {message.text}
        </Alert>
      ) : null}
    </Panel>
  );
}

const TABS = [
  { key: 'verify', label: 'Verify memberships' },
  { key: 'groups', label: 'Groups and logos' },
  { key: 'categories', label: 'Business categories' },
] as const;

function BusinessGroupsAdmin() {
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('verify');
  return (
    <>
      <PageHeader
        title="Business groups"
        description="Verify members' group memberships. A verified member shows the group logo on their profile."
      />
      <div
        role="tablist"
        aria-label="Business groups"
        className="mb-5 flex flex-wrap gap-1 border-b border-line"
      >
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            type="button"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-[15px]',
              tab === t.key
                ? 'border-brand font-medium text-brand'
                : 'border-transparent text-muted hover:text-ink',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'verify' ? <Verifications /> : null}
        {tab === 'groups' ? <Groups /> : null}
        {tab === 'categories' ? <Categories /> : null}
      </div>
    </>
  );
}

export default function BusinessGroupsAdminPage() {
  return (
    <RequirePermission permission="masterdata.manage">
      <BusinessGroupsAdmin />
    </RequirePermission>
  );
}
