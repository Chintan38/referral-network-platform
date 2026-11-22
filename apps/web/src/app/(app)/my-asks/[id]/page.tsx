'use client';

import type { AskDetail, MemberCard } from '@rnp/shared';
import Link from 'next/link';
import { Rocket } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { AskStatusBadge, PersonLine } from '@/components/network-bits';
import { MemberCardView, UrgencyBadge } from '@/components/people-bits';
import { PageHeader } from '@/components/page-header';
import { ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ApiRequestError, api } from '@/lib/api-client';
import { daysFromNow, describeTarget, formatDate } from '@/lib/network';
import { errorMessage, useApi } from '@/lib/use-api';

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-[var(--radius-control)] border border-line px-3 py-2">
      <p className="text-2xl font-semibold">{value}</p>
      <p className="text-sm text-muted">{label}</p>
    </div>
  );
}

/** Members who list the business category of the ask. */
function CategorySuggestions({ ask }: { ask: AskDetail }) {
  const { data } = useApi(
    () =>
      api.get<{ items: MemberCard[] }>('/v1/people/suggestions', {
        categoryId: ask.category?.id,
        cityId: ask.city?.id,
        limit: 5,
      }),
    [ask.category?.id, ask.city?.id],
  );
  if (!ask.category || !data || data.items.length === 0) return null;
  return (
    <section aria-labelledby="suggested">
      <h2 id="suggested" className="mb-2 font-semibold">
        Members who work with {ask.category.name}
      </h2>
      <ul className="space-y-2">
        {data.items.map((member) => (
          <li key={member.userId}>
            <MemberCardView member={member} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function AskDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, reload } = useApi(() => api.get<AskDetail>(`/v1/asks/${id}`), [id]);
  const [closeError, setCloseError] = useState<string | null>(null);

  async function boost() {
    setCloseError(null);
    try {
      await api.post(`/v1/asks/${id}/boost`);
      await reload();
    } catch (err) {
      setCloseError(
        err instanceof ApiRequestError && err.code === 'NO_CREDITS'
          ? 'You have no boost credits. Buy some in Plan and billing, or upgrade to Pro.'
          : errorMessage(err),
      );
    }
  }

  async function close() {
    if (!window.confirm('Close this ask? Members who have not answered will not be asked again.')) {
      return;
    }
    setCloseError(null);
    try {
      await api.post(`/v1/asks/${id}/close`);
      await reload();
    } catch (err) {
      setCloseError(errorMessage(err));
    }
  }

  if (error) return <ErrorState error={error} onRetry={() => void reload()} />;
  if (!data) return <LoadingList rows={3} />;
  const live = data.status === 'OPEN' || data.status === 'MATCHED';

  return (
    <>
      <PageHeader
        title={describeTarget(data)}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <AskStatusBadge status={data.status} />
            {data.boostedUntil ? (
              <Badge tone="brand">
                Boosted until {new Date(data.boostedUntil).toLocaleDateString('en-IN')}
              </Badge>
            ) : null}
          </span>
        }
        actions={
          live ? (
            <>
              <Button onClick={() => void boost()} title="Uses one boost credit">
                <Rocket aria-hidden="true" /> {data.boostedUntil ? 'Extend boost' : 'Boost'}
              </Button>
              <Button variant="outline" onClick={() => void close()}>
                Close ask
              </Button>
            </>
          ) : null
        }
      />
      {closeError ? (
        <Alert tone="danger" className="mb-4">
          {closeError}{' '}
          {closeError.startsWith('You have no boost credits') ? (
            <Link className="underline" href="/billing">
              Plan and billing
            </Link>
          ) : null}
        </Alert>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          <Panel>
            <h2 className="mb-2 font-semibold">Purpose</h2>
            <p className="whitespace-pre-line text-[15px]">{data.purpose}</p>
            <dl className="mt-4 grid grid-cols-[8rem_1fr] gap-y-1.5 text-[15px]">
              <dt className="text-muted">Urgency</dt>
              <dd>
                <UrgencyBadge urgency={data.urgency} />
              </dd>
              <dt className="text-muted">Visibility</dt>
              <dd>{data.visibility === 'PUBLIC' ? 'Public ask search' : 'Matched members only'}</dd>
              <dt className="text-muted">Posted</dt>
              <dd>{formatDate(data.createdAt)}</dd>
              <dt className="text-muted">{live ? 'Expires' : 'Ended'}</dt>
              <dd>
                {live ? daysFromNow(data.expiresAt) : formatDate(data.closedAt ?? data.expiresAt)}
              </dd>
            </dl>
          </Panel>

          <section aria-labelledby="intros">
            <h2 id="intros" className="mb-3 font-semibold">
              Introductions
            </h2>
            {data.introductions.length === 0 ? (
              <p className="rounded-[var(--radius-panel)] border border-dashed border-line bg-surface px-4 py-6 text-center text-[15px] text-muted">
                {data.matches.total === 0
                  ? 'Nobody matches yet. We keep looking and ask members as they add connections.'
                  : 'Waiting for a member to accept. You will be notified.'}
              </p>
            ) : (
              <ul className="space-y-3">
                {data.introductions.map((intro) => (
                  <li key={intro.id}>
                    <Panel className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <PersonLine person={intro.other} />
                        <p className="mt-1 text-sm text-muted">
                          Accepted {formatDate(intro.createdAt)}
                          {intro.unreadCount > 0 ? ` · ${intro.unreadCount} unread` : ''}
                        </p>
                        {intro.status === 'CLOSED' ? (
                          <Badge className="mt-2">Chat closed</Badge>
                        ) : null}
                      </div>
                      <Button asChild size="sm">
                        <Link href={`/chats/${intro.id}`}>Open chat</Link>
                      </Button>
                    </Panel>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside aria-label="Members asked" className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <Count label="Asked" value={data.matches.total} />
            <Count label="Waiting" value={data.matches.pending} />
            <Count label="Accepted" value={data.matches.accepted} />
            <Count label="Declined" value={data.matches.declined} />
          </div>
          <p className="text-sm text-muted">
            Members who decline or do not answer stay anonymous. Their contacts are never shown.
          </p>
          {data.category ? <CategorySuggestions ask={data} /> : null}
        </aside>
      </div>
    </>
  );
}
