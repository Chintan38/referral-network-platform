'use client';

import {
  SOCIAL_PLATFORM_LABELS,
  type MemberConnectionView,
  type PersonProfileView,
  type RatingSummary,
  type TestimonialView,
} from '@rnp/shared';
import { BadgeCheck, ExternalLink, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Avatar, GroupBadges, Logo } from '@/components/people-bits';
import { ReportButton } from '@/components/report-button';
import { AchievementBadges, LevelBadge, Stars, TestimonialCard } from '@/components/points-bits';
import { ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import { formatRupees } from '@/lib/network';
import { errorMessage, useApi } from '@/lib/use-api';

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-[var(--radius-control)] border border-line px-3 py-2.5">
      <p className="text-xl font-semibold sm:text-2xl">{value}</p>
      <p className="text-sm text-muted">{label}</p>
      {note ? <p className="text-xs text-muted">{note}</p> : null}
    </div>
  );
}

/** Send, accept, cancel or remove a member connection. */
function ConnectActions({
  person,
  onChanged,
}: {
  person: PersonProfileView;
  onChanged: () => Promise<void>;
}) {
  const [writing, setWriting] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const state = person.memberConnection;

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      setWriting(false);
      setMessage('');
      await onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const send = () =>
    run(() =>
      api.post<MemberConnectionView>(`/v1/people/${person.userId}/connect`, {
        message: message.trim() || undefined,
      }),
    );

  let content;
  if (state?.status === 'ACCEPTED') {
    content = (
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="success">Connected</Badge>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => {
            if (window.confirm(`Remove your connection with ${person.name}?`)) {
              void run(() => api.delete(`/v1/member-connections/${state.id}`));
            }
          }}
        >
          Remove connection
        </Button>
      </div>
    );
  } else if (state?.status === 'PENDING' && state.direction === 'SENT') {
    content = (
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="warning">Request sent</Badge>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => void run(() => api.delete(`/v1/member-connections/${state.id}`))}
        >
          Cancel request
        </Button>
      </div>
    );
  } else if (state?.status === 'PENDING' && state.direction === 'RECEIVED') {
    content = (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm">{person.name} wants to connect.</span>
        <Button
          size="sm"
          disabled={busy}
          onClick={() => void run(() => api.post(`/v1/member-connections/${state.id}/accept`))}
        >
          Accept
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void run(() => api.post(`/v1/member-connections/${state.id}/decline`))}
        >
          Decline
        </Button>
      </div>
    );
  } else if (writing) {
    content = (
      <div className="w-full max-w-md space-y-2">
        <label htmlFor="connect-message" className="text-sm font-medium">
          Add a note (optional)
        </label>
        <Textarea
          id="connect-message"
          maxLength={500}
          value={message}
          placeholder="We met at the BNI meeting last week."
          onChange={(event) => setMessage(event.target.value)}
        />
        <div className="flex gap-2">
          <Button disabled={busy} onClick={() => void send()}>
            {busy ? 'Sending…' : 'Send request'}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => setWriting(false)}>
            Cancel
          </Button>
        </div>
      </div>
    );
  } else {
    content = (
      <Button onClick={() => setWriting(true)}>
        <UserPlus aria-hidden="true" /> Send connection request
      </Button>
    );
  }
  return (
    <div className="space-y-2">
      {content}
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </div>
  );
}

/** Approved testimonials about the member. */
function Testimonials({ userId }: { userId: string }) {
  const { data } = useApi(
    () =>
      api.get<{ items: TestimonialView[]; rating: RatingSummary }>(
        `/v1/people/${userId}/testimonials`,
      ),
    [userId],
  );
  if (!data || data.items.length === 0) return null;
  return (
    <section aria-labelledby="testimonials-title">
      <h2 id="testimonials-title" className="mb-3 font-semibold">
        Testimonials
      </h2>
      <ul className="space-y-3">
        {data.items.map((t) => (
          <li key={t.id}>
            <TestimonialCard testimonial={t} />
            <ReportButton targetType="TESTIMONIAL" targetId={t.id} what="this testimonial" />
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * A member's profile as other members see it: photo, business, categories, verified group
 * badges, points and referral totals, and the links visible to the viewer.
 */
export default function PersonPage() {
  const params = useParams<{ id: string }>();
  const { me } = useAuth();
  const id = params.id === 'me' ? (me?.id ?? '') : params.id;
  const { data, error, reload } = useApi(
    () => api.get<PersonProfileView>(`/v1/people/${id}`),
    [id],
  );

  if (error) return <ErrorState error={error} onRetry={() => void reload()} />;
  if (!data) return <LoadingList rows={2} />;

  const { stats } = data;
  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-start gap-4">
        <Avatar name={data.name} photoUrl={data.photoUrl} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold sm:text-[28px]">{data.name}</h1>
          <p className="text-muted">
            {[data.designation, data.companyName].filter(Boolean).join(', ') || 'Member'}
            {data.cityName ? ` · ${data.cityName}` : ''}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {data.verified ? (
              <Badge tone="success">
                <BadgeCheck className="mr-1 size-3.5" aria-hidden="true" /> Verified member
              </Badge>
            ) : null}
            <LevelBadge level={data.level} />
            {data.rating.average !== null ? (
              <span className="inline-flex items-center gap-1 text-sm">
                <Stars rating={Math.round(data.rating.average)} />
                {data.rating.average} ({data.rating.count})
              </span>
            ) : null}
          </div>
          {data.achievements.length > 0 ? (
            <div className="mt-2">
              <AchievementBadges achievements={data.achievements} />
            </div>
          ) : null}
          {data.badges.some((b) => b.verified) ? (
            <div className="mt-2">
              <GroupBadges badges={data.badges.filter((b) => b.verified)} />
            </div>
          ) : null}
        </div>
        {data.isMe ? (
          <Button asChild variant="outline">
            <Link href="/settings/profile">Edit profile</Link>
          </Button>
        ) : (
          <ReportButton targetType="MEMBER" targetId={data.userId} what={data.name} />
        )}
      </div>

      {!data.isMe ? <ConnectActions person={data} onChanged={reload} /> : null}

      <section aria-labelledby="stats-title">
        <h2 id="stats-title" className="sr-only">
          Points and business
        </h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Stat label="Points earned" value={String(stats.points)} />
          <Stat
            label="Business given"
            value={formatRupees(stats.businessGiven)}
            note={`${stats.businessGivenCount} deals · ${stats.referralsGiven} referrals made`}
          />
          <Stat
            label="Business received"
            value={formatRupees(stats.businessReceived)}
            note={`${stats.businessReceivedCount} deals · ${stats.referralsReceived} referrals received`}
          />
        </div>
      </section>

      {data.companies.length > 0 ? (
        <Panel>
          <h2 className="mb-3 font-semibold">Business</h2>
          <ul className="space-y-3">
            {data.companies.map((company) => (
              <li key={company.name} className="flex items-center gap-3">
                <Logo name={company.name} url={company.logoUrl} className="size-12" />
                <div>
                  <p className="font-medium">{company.name}</p>
                  {company.designation ? (
                    <p className="text-sm text-muted">{company.designation}</p>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {data.categories.length > 0 ? (
        <Panel>
          <h2 className="mb-3 font-semibold">Works with</h2>
          <ul className="flex flex-wrap gap-2">
            {data.categories.map((category) => (
              <li key={category.id}>
                <Link
                  href={`/people?categoryId=${category.id}`}
                  className="inline-block rounded-full border border-line px-3 py-1 text-sm hover:bg-accent"
                >
                  {category.name}
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      <Testimonials userId={data.userId} />

      {data.bio ? (
        <Panel>
          <h2 className="mb-2 font-semibold">About</h2>
          <p className="whitespace-pre-line text-[15px]">{data.bio}</p>
          {data.languages.length > 0 ? (
            <p className="mt-3 text-sm text-muted">Speaks {data.languages.join(', ')}</p>
          ) : null}
        </Panel>
      ) : null}

      <Panel>
        <h2 className="mb-3 font-semibold">Business groups</h2>
        <GroupBadges
          badges={data.badges}
          empty={<p className="text-[15px] text-muted">No group memberships added.</p>}
        />
      </Panel>

      <Panel>
        <h2 className="mb-3 font-semibold">Links</h2>
        {data.socialLinks.length === 0 ? (
          <p className="text-[15px] text-muted">
            {data.isMe ? 'Add links in your profile settings.' : 'No links to show.'}
          </p>
        ) : (
          <ul className="space-y-2">
            {data.socialLinks.map((link) => (
              <li key={link.platform}>
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="inline-flex items-center gap-1.5 text-[15px] text-brand underline-offset-4 hover:underline"
                >
                  {SOCIAL_PLATFORM_LABELS[link.platform]}{' '}
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </a>
                {data.isMe && link.visibility === 'AFTER_CONNECT' ? (
                  <span className="ml-2 text-sm text-muted">shown to connected members</span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {!data.isMe && !data.connected ? (
          <p className="mt-3 text-sm text-muted">Some links are shown only after you connect.</p>
        ) : null}
      </Panel>
    </div>
  );
}
