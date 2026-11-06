'use client';

import {
  fileUrl,
  LINK_VISIBILITIES,
  SOCIAL_PLATFORM_LABELS,
  SOCIAL_PLATFORMS,
  type BusinessGroupView,
  type LinkVisibility,
  type LookupItem,
  type MyCompany,
  type MyMembership,
  type SocialLink,
  type SocialPlatform,
} from '@rnp/shared';
import { BadgeCheck, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { CompanyPicker } from './company-picker';
import { CitySelect } from './network-bits';
import { Avatar, ImageUploadButtons, Logo } from './people-bits';
import { ErrorState, LoadingList, Panel } from './states';
import { Alert } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select } from './ui/select';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import { useLookups } from '@/lib/lookups';
import { errorMessage, useApi } from '@/lib/use-api';

const VISIBILITY_LABEL: Record<LinkVisibility, string> = {
  PUBLIC: 'Everyone',
  AFTER_CONNECT: 'Connected members only',
};

/** Profile photo shown on the profile, asks, chats and search results. */
export function PhotoSection() {
  const { me, reload } = useAuth();
  const name = me?.profile?.fullName ?? me?.email ?? '';
  const photoUrl = fileUrl(me?.profile?.photoFileId);
  return (
    <Panel>
      <h2 className="font-semibold">Profile photo</h2>
      <p className="mb-4 mt-1 text-sm text-muted">
        A clear photo of your face helps members trust you.
      </p>
      <div className="flex flex-wrap items-center gap-4">
        <Avatar name={name} photoUrl={photoUrl} size="lg" />
        <ImageUploadButtons
          label="photo"
          hasImage={Boolean(photoUrl)}
          onUpload={async (file) => {
            await api.upload('/v1/me/photo', file, file.name);
            await reload();
          }}
          onRemove={async () => {
            await api.delete('/v1/me/photo');
            await reload();
          }}
        />
      </div>
    </Panel>
  );
}

export function MyCompaniesSection() {
  const { data, error, reload } = useApi(
    () => api.get<{ items: MyCompany[] }>('/v1/me/companies'),
    [],
  );
  const [company, setCompany] = useState<LookupItem | null>(null);
  const [designation, setDesignation] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setActionError(null);
    try {
      await action();
      await reload();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    if (!company) return;
    await run(() =>
      api.post('/v1/me/companies', {
        companyId: company.id,
        designation: designation.trim() || undefined,
      }),
    );
    setCompany(null);
    setDesignation('');
  }

  return (
    <Panel>
      <h2 className="font-semibold">Your business</h2>
      <p className="mb-4 mt-1 text-sm text-muted">
        The primary company is shown with your name. Add your company logo to your business profile.
      </p>
      {error ? <ErrorState error={error} onRetry={() => void reload()} /> : null}
      {!data && !error ? <LoadingList rows={1} /> : null}
      {data && data.items.length > 0 ? (
        <ul className="mb-4 space-y-2">
          {data.items.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-start justify-between gap-3 rounded-[var(--radius-control)] border border-line px-3 py-3"
            >
              <div className="flex min-w-0 items-start gap-3">
                <Logo name={item.name} url={item.logoUrl} />
                <div className="min-w-0">
                  <p>
                    <span className="font-medium">{item.name}</span>
                    {item.designation ? (
                      <span className="text-muted"> · {item.designation}</span>
                    ) : null}
                    {item.isPrimary ? (
                      <Badge tone="brand" className="ml-2">
                        Primary
                      </Badge>
                    ) : null}
                  </p>
                  <div className="mt-2">
                    <ImageUploadButtons
                      label="logo"
                      hasImage={Boolean(item.logoUrl)}
                      onUpload={async (file) => {
                        await api.upload(`/v1/me/companies/${item.id}/logo`, file, file.name);
                        await reload();
                      }}
                      onRemove={async () => {
                        await api.delete(`/v1/me/companies/${item.id}/logo`);
                        await reload();
                      }}
                    />
                  </div>
                </div>
              </div>
              <span className="flex gap-1">
                {!item.isPrimary ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void run(() => api.patch(`/v1/me/companies/${item.id}`, { isPrimary: true }))
                    }
                  >
                    Make primary
                  </Button>
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ${item.name}`}
                  disabled={busy}
                  onClick={() => void run(() => api.delete(`/v1/me/companies/${item.id}`))}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <form onSubmit={add} className="grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="my-company">Add a company</Label>
          <CompanyPicker id="my-company" value={company} onChange={setCompany} allowCreate />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="my-designation">Your role there</Label>
          <Input
            id="my-designation"
            maxLength={120}
            placeholder="Founder"
            value={designation}
            onChange={(event) => setDesignation(event.target.value)}
          />
        </div>
        <Button type="submit" variant="outline" disabled={!company || busy}>
          Add
        </Button>
      </form>
      {actionError ? (
        <Alert tone="danger" className="mt-3">
          {actionError}
        </Alert>
      ) : null}
    </Panel>
  );
}

/** Business categories the member works with: shown on the profile and used for suggestions. */
export function CategoriesSection() {
  const { lookups } = useLookups();
  const mine = useApi(() => api.get<{ items: LookupItem[] }>('/v1/me/categories'), []);
  if (mine.error) return <ErrorState error={mine.error} onRetry={() => void mine.reload()} />;
  if (!mine.data || !lookups) return <LoadingList rows={1} />;
  return (
    <CategoriesForm all={lookups.businessCategories} initial={mine.data.items.map((c) => c.id)} />
  );
}

const MAX_CATEGORIES = 10;

function CategoriesForm({ all, initial }: { all: LookupItem[]; initial: string[] }) {
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(initial));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  function toggle(id: string) {
    setMessage(null);
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else if (next.size < MAX_CATEGORIES) next.add(id);
      return next;
    });
  }

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      await api.put('/v1/me/categories', { categoryIds: [...chosen] });
      setMessage({ tone: 'success', text: 'Categories saved.' });
    } catch (err) {
      setMessage({ tone: 'danger', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <h2 className="font-semibold">Business categories</h2>
      <p className="mb-4 mt-1 text-sm text-muted">
        Industries you work with, for example Schools or Hospitals. Members looking for these
        categories are shown your profile. Choose up to {MAX_CATEGORIES}.
      </p>
      <fieldset>
        <legend className="sr-only">Business categories</legend>
        <div className="flex flex-wrap gap-2">
          {all.map((category) => {
            const on = chosen.has(category.id);
            return (
              <label
                key={category.id}
                className={
                  'cursor-pointer rounded-full border px-3 py-1.5 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand ' +
                  (on
                    ? 'border-brand bg-brand/10 font-medium text-brand'
                    : 'border-line hover:bg-accent')
                }
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={on}
                  onChange={() => toggle(category.id)}
                />
                {category.name}
              </label>
            );
          })}
        </div>
      </fieldset>
      <p className="mt-3 text-sm text-muted" aria-live="polite">
        {chosen.size} of {MAX_CATEGORIES} chosen
      </p>
      {message ? (
        <Alert tone={message.tone} className="mt-3">
          {message.text}
        </Alert>
      ) : null}
      <Button className="mt-3" variant="outline" disabled={busy} onClick={() => void save()}>
        {busy ? 'Saving…' : 'Save categories'}
      </Button>
    </Panel>
  );
}

const NEW_CHAPTER = '__new__';

export function MembershipsSection() {
  const { lookups } = useLookups();
  const mine = useApi(() => api.get<{ items: MyMembership[] }>('/v1/me/memberships'), []);
  const groups = useApi(
    () => api.get<{ items: BusinessGroupView[] }>('/v1/master/groups', undefined, { auth: false }),
    [],
  );
  const [groupId, setGroupId] = useState('');
  const [cityId, setCityId] = useState('');
  const [chapterId, setChapterId] = useState('');
  const [chapterName, setChapterName] = useState('');
  const [memberNumber, setMemberNumber] = useState('');
  const [joinYear, setJoinYear] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const group = groups.data?.items.find((g) => g.id === groupId);
  // Chapters of the group in the chosen city; every chapter when no city is chosen yet.
  const chapters = (group?.cities ?? [])
    .filter((c) => !cityId || c.city.id === cityId)
    .flatMap((c) => c.chapters.map((chapter) => ({ ...chapter, cityName: c.city.name })));
  const addingChapter = chapterId === NEW_CHAPTER;
  const ready =
    Boolean(groupId) && (!addingChapter || (chapterName.trim().length >= 2 && Boolean(cityId)));

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setActionError(null);
    try {
      await action();
      await mine.reload();
      return true;
    } catch (err) {
      setActionError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    if (!ready) return;
    const ok = await run(() =>
      api.post('/v1/me/memberships', {
        groupId,
        ...(addingChapter
          ? { chapterName: chapterName.trim(), cityId }
          : { chapterId: chapterId || undefined }),
        memberNumber: memberNumber.trim() || undefined,
        joinYear: joinYear === '' ? undefined : Number(joinYear),
      }),
    );
    if (ok) {
      // A new chapter now appears in the list for everyone.
      if (addingChapter) await groups.reload();
      setGroupId('');
      setCityId('');
      setChapterId('');
      setChapterName('');
      setMemberNumber('');
      setJoinYear('');
    }
  }

  return (
    <Panel>
      <h2 className="font-semibold">Business groups</h2>
      <p className="mb-4 mt-1 text-sm text-muted">
        BNI, Rotary, Lions and others. An admin verifies your membership; then the group logo shows
        on your profile.
      </p>
      {mine.error ? <ErrorState error={mine.error} onRetry={() => void mine.reload()} /> : null}
      {mine.data && mine.data.items.length > 0 ? (
        <ul className="mb-4 space-y-2">
          {mine.data.items.map((m) => (
            <li
              key={m.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-line px-3 py-2"
            >
              <span className="inline-flex flex-wrap items-center gap-1.5">
                {m.status === 'VERIFIED' && m.groupLogoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.groupLogoUrl} alt="" className="size-6 rounded-full object-contain" />
                ) : null}
                {m.status === 'VERIFIED' ? (
                  <BadgeCheck className="size-4 text-success" aria-label="Verified" />
                ) : null}
                <span className="font-medium">{m.groupName}</span>
                {m.chapterName ? (
                  <span className="text-muted">
                    {m.chapterName}
                    {m.cityName ? `, ${m.cityName}` : ''}
                  </span>
                ) : null}
                {m.status === 'PENDING' ? (
                  <Badge tone="warning">Waiting for verification</Badge>
                ) : null}
                {m.status === 'REJECTED' ? <Badge tone="danger">Not verified</Badge> : null}
              </span>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Remove ${m.groupName}`}
                disabled={busy}
                onClick={() => void run(() => api.delete(`/v1/me/memberships/${m.id}`))}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <form onSubmit={add} className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="group">Group</Label>
          <Select
            id="group"
            value={groupId}
            onChange={(event) => {
              setGroupId(event.target.value);
              setChapterId('');
            }}
          >
            <option value="">Choose a group</option>
            {groups.data?.items.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="chapter-city">City of your chapter</Label>
          <CitySelect
            id="chapter-city"
            lookups={lookups}
            anyLabel="Choose a city"
            value={cityId}
            disabled={!groupId}
            onChange={(event) => {
              setCityId(event.target.value);
              if (chapterId !== NEW_CHAPTER) setChapterId('');
            }}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="chapter">Chapter name</Label>
          <Select
            id="chapter"
            value={chapterId}
            disabled={!groupId}
            onChange={(event) => setChapterId(event.target.value)}
          >
            <option value="">{chapters.length > 0 ? 'Choose your chapter' : 'No chapter'}</option>
            {chapters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}, {c.cityName}
              </option>
            ))}
            <option value={NEW_CHAPTER}>My chapter is not listed: add it</option>
          </Select>
        </div>
        {addingChapter ? (
          <div className="space-y-1.5">
            <Label htmlFor="chapter-name">New chapter name</Label>
            <Input
              id="chapter-name"
              maxLength={120}
              placeholder="BNI Vadodara Titans"
              value={chapterName}
              onChange={(event) => setChapterName(event.target.value)}
              aria-describedby="chapter-name-help"
            />
            <p id="chapter-name-help" className="text-sm text-muted">
              {cityId ? 'Added to the list for other members too.' : 'Choose the city first.'}
            </p>
          </div>
        ) : null}
        <div className="space-y-1.5">
          <Label htmlFor="member-number">Member ID (optional)</Label>
          <Input
            id="member-number"
            maxLength={60}
            value={memberNumber}
            onChange={(event) => setMemberNumber(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="join-year">Year joined (optional)</Label>
          <Input
            id="join-year"
            type="number"
            inputMode="numeric"
            min={1900}
            max={2100}
            value={joinYear}
            onChange={(event) => setJoinYear(event.target.value)}
          />
        </div>
        <div className="sm:col-span-2">
          <Button type="submit" variant="outline" disabled={!ready || busy}>
            Add membership
          </Button>
        </div>
      </form>
      {actionError ? (
        <Alert tone="danger" className="mt-3">
          {actionError}
        </Alert>
      ) : null}
    </Panel>
  );
}

type LinkDraft = { url: string; visibility: LinkVisibility };

export function SocialLinksSection() {
  const { data, error, reload } = useApi(
    () => api.get<{ items: SocialLink[] }>('/v1/profile/social-links'),
    [],
  );
  if (error) return <ErrorState error={error} onRetry={() => void reload()} />;
  if (!data) return <LoadingList rows={1} />;
  return <SocialLinksForm initial={data.items} />;
}

function SocialLinksForm({ initial }: { initial: SocialLink[] }) {
  const [drafts, setDrafts] = useState<Record<SocialPlatform, LinkDraft>>(() => {
    const result = {} as Record<SocialPlatform, LinkDraft>;
    for (const platform of SOCIAL_PLATFORMS) {
      const link = initial.find((l) => l.platform === platform);
      result[platform] = { url: link?.url ?? '', visibility: link?.visibility ?? 'PUBLIC' };
    }
    return result;
  });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  function update(platform: SocialPlatform, change: Partial<LinkDraft>) {
    setDrafts((current) => ({ ...current, [platform]: { ...current[platform], ...change } }));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    const links = SOCIAL_PLATFORMS.filter((p) => drafts[p].url.trim()).map((platform) => ({
      platform,
      url: drafts[platform].url.trim(),
      visibility: drafts[platform].visibility,
    }));
    try {
      await api.put('/v1/profile/social-links', { links });
      setMessage({ tone: 'success', text: 'Links saved.' });
    } catch (err) {
      setMessage({ tone: 'danger', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <h2 className="font-semibold">Social links</h2>
      <p className="mb-4 mt-1 text-sm text-muted">
        Full addresses starting with https://. Choose who sees each link.
      </p>
      <form onSubmit={save} className="space-y-3">
        {SOCIAL_PLATFORMS.map((platform) => (
          <div key={platform} className="grid gap-2 sm:grid-cols-[9rem_1fr_11rem] sm:items-center">
            <Label htmlFor={`link-${platform}`}>{SOCIAL_PLATFORM_LABELS[platform]}</Label>
            <Input
              id={`link-${platform}`}
              type="url"
              inputMode="url"
              placeholder="https://"
              value={drafts[platform].url}
              onChange={(event) => update(platform, { url: event.target.value })}
            />
            <Select
              aria-label={`Who sees your ${SOCIAL_PLATFORM_LABELS[platform]} link`}
              value={drafts[platform].visibility}
              onChange={(event) =>
                update(platform, { visibility: event.target.value as LinkVisibility })
              }
            >
              {LINK_VISIBILITIES.map((v) => (
                <option key={v} value={v}>
                  {VISIBILITY_LABEL[v]}
                </option>
              ))}
            </Select>
          </div>
        ))}
        {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
        <Button type="submit" variant="outline" disabled={busy}>
          {busy ? 'Saving…' : 'Save links'}
        </Button>
      </form>
    </Panel>
  );
}
