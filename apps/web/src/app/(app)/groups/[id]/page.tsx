'use client';

import type {
  AnnouncementView,
  GroupSpaceView,
  MemberSearchResult,
  PublicAskView,
} from '@rnp/shared';
import { Pin, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Leaderboard } from '@/components/leaderboard';
import { PersonLine } from '@/components/network-bits';
import { PageHeader } from '@/components/page-header';
import { Pagination } from '@/components/pagination';
import { Logo, MemberCardView, UrgencyBadge } from '@/components/people-bits';
import { EmptyState, ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api-client';
import { daysFromNow, describeTarget, formatDate } from '@/lib/network';
import type { Paginated } from '@/lib/types';
import { errorMessage, useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

type Scope = { cityId: string; chapterId: string };

/** "chapter:<id>" or "city:<id>" or "" for the whole group. */
function ScopeSelect({
  space,
  value,
  onChange,
  id,
  allLabel,
}: {
  space: GroupSpaceView;
  value: Scope;
  onChange: (scope: Scope) => void;
  id: string;
  allLabel: string;
}) {
  const current = value.chapterId
    ? `chapter:${value.chapterId}`
    : value.cityId
      ? `city:${value.cityId}`
      : '';
  return (
    <Select
      id={id}
      value={current}
      onChange={(event) => {
        const [kind, scopeId] = event.target.value.split(':');
        onChange({
          cityId: kind === 'city' ? scopeId! : '',
          chapterId: kind === 'chapter' ? scopeId! : '',
        });
      }}
    >
      <option value="">{allLabel}</option>
      {space.cities.map((city) => (
        <optgroup key={city.id} label={city.name}>
          <option value={`city:${city.id}`}>All of {city.name}</option>
          {city.chapters.map((chapter) => (
            <option key={chapter.id} value={`chapter:${chapter.id}`}>
              {chapter.name} ({chapter.verifiedMembers})
            </option>
          ))}
        </optgroup>
      ))}
    </Select>
  );
}

function AnnouncementForm({ space, onPosted }: { space: GroupSpaceView; onPosted: () => void }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [scope, setScope] = useState<Scope>({ cityId: '', chapterId: '' });
  const [pinned, setPinned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post(`/v1/groups/${space.id}/announcements`, {
        title: title.trim(),
        body: body.trim(),
        cityId: scope.cityId || undefined,
        chapterId: scope.chapterId || undefined,
        pinned,
      });
      setTitle('');
      setBody('');
      setPinned(false);
      onPosted();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <h3 className="mb-3 font-semibold">Post an announcement</h3>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="announcement-title">Title</Label>
            <Input
              id="announcement-title"
              maxLength={150}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="announcement-scope">For</Label>
            <ScopeSelect
              id="announcement-scope"
              space={space}
              value={scope}
              onChange={setScope}
              allLabel="All members of the group"
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="announcement-body">Message</Label>
          <Textarea
            id="announcement-body"
            maxLength={4000}
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
        </div>
        <label className="flex items-center gap-2 text-[15px]">
          <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
          Pin to the top
        </label>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Button type="submit" disabled={busy || title.trim().length < 3 || body.trim().length < 3}>
          {busy ? 'Posting…' : 'Post and notify members'}
        </Button>
      </form>
    </Panel>
  );
}

function Announcements({ space }: { space: GroupSpaceView }) {
  const { data, error, reload } = useApi(
    () => api.get<{ items: AnnouncementView[] }>(`/v1/groups/${space.id}/announcements`),
    [space.id],
  );
  const [removeError, setRemoveError] = useState<string | null>(null);

  if (!space.canRead) {
    return (
      <EmptyState title="For verified members">
        {space.myMembership?.status === 'PENDING'
          ? 'Your membership is waiting for an admin to verify it.'
          : 'Add this group to your profile; an admin verifies it, then you can read announcements.'}
      </EmptyState>
    );
  }

  async function remove(id: string) {
    if (!window.confirm('Remove this announcement?')) return;
    setRemoveError(null);
    try {
      await api.delete(`/v1/groups/announcements/${id}`);
      await reload();
    } catch (err) {
      setRemoveError(errorMessage(err));
    }
  }

  return (
    <div className="space-y-4">
      {space.canPost ? <AnnouncementForm space={space} onPosted={() => void reload()} /> : null}
      {removeError ? <Alert tone="danger">{removeError}</Alert> : null}
      {error ? (
        <ErrorState error={error} onRetry={() => void reload()} />
      ) : !data ? (
        <LoadingList rows={2} />
      ) : data.items.length === 0 ? (
        <EmptyState title="No announcements yet" />
      ) : (
        <ul className="space-y-3">
          {data.items.map((a) => (
            <li key={a.id}>
              <Panel>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="font-semibold">
                    {a.pinned ? (
                      <Pin className="mr-1 inline size-4 text-brand" aria-label="Pinned" />
                    ) : null}
                    {a.title}
                  </h3>
                  <div className="flex items-center gap-2">
                    <Badge>{a.chapterName ?? a.cityName ?? 'Whole group'}</Badge>
                    {space.canPost ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove ${a.title}`}
                        onClick={() => void remove(a.id)}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                </div>
                <p className="mt-2 whitespace-pre-line text-[15px]">{a.body}</p>
                <p className="mt-2 text-sm text-muted">
                  {a.author.name} · {formatDate(a.createdAt)}
                </p>
              </Panel>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Members({ space }: { space: GroupSpaceView }) {
  const [scope, setScope] = useState<Scope>({ cityId: '', chapterId: '' });
  const [page, setPage] = useState(1);
  const { data, error, reload } = useApi(
    () =>
      api.get<MemberSearchResult>('/v1/people', {
        groupId: space.id,
        chapterId: scope.chapterId,
        cityId: scope.cityId,
        page,
        pageSize: 20,
      }),
    [space.id, scope.chapterId, scope.cityId, page],
  );
  return (
    <div className="space-y-4">
      <div className="max-w-sm space-y-1.5">
        <Label htmlFor="members-scope">Show</Label>
        <ScopeSelect
          id="members-scope"
          space={space}
          value={scope}
          onChange={(next) => {
            setScope(next);
            setPage(1);
          }}
          allLabel="All verified members"
        />
      </div>
      {error ? (
        <ErrorState error={error} onRetry={() => void reload()} />
      ) : !data ? (
        <LoadingList rows={3} />
      ) : data.items.length === 0 ? (
        <EmptyState title="No verified members here yet" />
      ) : (
        <>
          <ul className="space-y-3">
            {data.items.map((member) => (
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
          <Pagination
            page={data.page}
            pageSize={data.pageSize}
            total={data.total}
            onPage={setPage}
          />
        </>
      )}
    </div>
  );
}

function Asks({ space }: { space: GroupSpaceView }) {
  const [page, setPage] = useState(1);
  const { data, error, reload } = useApi(
    () =>
      api.get<Paginated<PublicAskView>>('/v1/public/asks', {
        groupId: space.id,
        page,
        pageSize: 20,
      }),
    [space.id, page],
  );
  if (error) return <ErrorState error={error} onRetry={() => void reload()} />;
  if (!data) return <LoadingList rows={3} />;
  if (data.items.length === 0) {
    return (
      <EmptyState title="No open asks from this group">
        Public asks posted by verified members of {space.name} appear here.
      </EmptyState>
    );
  }
  return (
    <>
      <ul className="space-y-3">
        {data.items.map((ask) => (
          <li key={ask.id}>
            <Panel>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="font-semibold">{describeTarget(ask)}</h3>
                <UrgencyBadge urgency={ask.urgency} />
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
            </Panel>
          </li>
        ))}
      </ul>
      <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
    </>
  );
}

const TABS = [
  { key: 'announcements', label: 'Announcements' },
  { key: 'members', label: 'Members' },
  { key: 'asks', label: 'Asks' },
  { key: 'leaderboard', label: 'Leaderboard' },
] as const;

/** A group space: announcements, member directory, asks feed and leaderboard. */
export default function GroupSpacePage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, reload } = useApi(() => api.get<GroupSpaceView>(`/v1/groups/${id}`), [id]);
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('announcements');

  if (error) return <ErrorState error={error} onRetry={() => void reload()} />;
  if (!data) return <LoadingList rows={3} />;

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <Logo name={data.name} url={data.logoUrl} className="size-16" />
        <div className="min-w-0 flex-1">
          <PageHeader
            title={data.name}
            description={`${data.verifiedMembers} verified ${data.verifiedMembers === 1 ? 'member' : 'members'}${
              data.myMembership
                ? ` · You: ${
                    data.myMembership.status === 'VERIFIED'
                      ? 'verified member'
                      : data.myMembership.status === 'PENDING'
                        ? 'waiting for verification'
                        : 'not verified'
                  }${data.myMembership.chapterName ? `, ${data.myMembership.chapterName}` : ''}`
                : ''
            }`}
          />
        </div>
      </div>
      <div
        role="tablist"
        aria-label={data.name}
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
        {tab === 'announcements' ? <Announcements space={data} /> : null}
        {tab === 'members' ? <Members space={data} /> : null}
        {tab === 'asks' ? <Asks space={data} /> : null}
        {tab === 'leaderboard' ? (
          <Leaderboard groupId={data.id} title={`Top 10 in ${data.name}`} />
        ) : null}
      </div>
    </>
  );
}
