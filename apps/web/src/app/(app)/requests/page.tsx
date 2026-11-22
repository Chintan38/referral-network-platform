'use client';

import type { IntroductionView, MatchRequestView } from '@rnp/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { MatchStatusBadge, PersonLine } from '@/components/network-bits';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api-client';
import { UrgencyBadge } from '@/components/people-bits';
import { Badge } from '@/components/ui/badge';
import { ReportButton } from '@/components/report-button';
import { daysFromNow, describeTarget } from '@/lib/network';
import { errorMessage, useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

function RequestCard({
  request,
  onChanged,
}: {
  request: MatchRequestView;
  onChanged: () => Promise<void>;
}) {
  const router = useRouter();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = request.status === 'PENDING';

  async function accept() {
    setBusy(true);
    setError(null);
    try {
      const intro = await api.post<IntroductionView>(`/v1/matches/${request.id}/accept`);
      router.push(`/chats/${intro.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
      await onChanged();
    }
  }

  async function decline() {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/v1/matches/${request.id}/decline`, { reason: reason.trim() || undefined });
      await onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm text-muted">
            <PersonLine person={request.asker} /> is looking for
          </p>
          <h2 className="mt-1 font-semibold">{describeTarget(request.ask)}</h2>
        </div>
        <span className="flex items-center gap-1">
          <MatchStatusBadge status={request.status} />
          <ReportButton targetType="ASK" targetId={request.ask.id} what="this ask" />
        </span>
      </div>
      <p className="mt-3 whitespace-pre-line text-[15px]">{request.ask.purpose}</p>
      <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted">
        <UrgencyBadge urgency={request.ask.urgency} />
        {request.ask.boosted ? <Badge tone="brand">Boosted</Badge> : null}
        {pending ? <span>Ask expires {daysFromNow(request.ask.expiresAt)}</span> : null}
      </p>
      <p className="mt-2 rounded-[var(--radius-control)] bg-accent px-3 py-2 text-sm">
        Your matching connection: {describeTarget(request.connection)}. Nothing about this person is
        shared. If you accept, a chat opens with the asker and you decide how to make the
        introduction. You earn points for each introduction.
      </p>
      {error ? (
        <Alert tone="danger" className="mt-3">
          {error}
        </Alert>
      ) : null}
      {pending && !declining ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => void accept()}>
            {busy ? 'Opening chat…' : 'Accept and open chat'}
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => setDeclining(true)}>
            Decline
          </Button>
        </div>
      ) : null}
      {pending && declining ? (
        <div className="mt-4 space-y-2">
          <Label htmlFor={`reason-${request.id}`}>
            Reason (optional, never shown to the asker)
          </Label>
          <Textarea
            id={`reason-${request.id}`}
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <div className="flex gap-2">
            <Button variant="destructive" disabled={busy} onClick={() => void decline()}>
              Decline request
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setDeclining(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
      {request.introductionId ? (
        <Button asChild variant="outline" size="sm" className="mt-4">
          <Link href={`/chats/${request.introductionId}`}>Open chat</Link>
        </Button>
      ) : null}
    </Panel>
  );
}

export default function RequestsPage() {
  const [tab, setTab] = useState<'pending' | 'answered'>('pending');
  const { data, error, loading, reload } = useApi(
    () => api.get<{ items: MatchRequestView[] }>('/v1/matches/incoming'),
    [],
  );
  const items = (data?.items ?? []).filter((r) =>
    tab === 'pending' ? r.status === 'PENDING' : r.status !== 'PENDING',
  );
  const pendingCount = data?.items.filter((r) => r.status === 'PENDING').length ?? 0;

  return (
    <>
      <PageHeader
        title="Requests"
        description="Members whose asks match one of your connections. Each request is private to you."
      />
      <div role="tablist" aria-label="Requests" className="mb-4 flex gap-1 border-b border-line">
        {(['pending', 'answered'] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-[15px]',
              tab === value
                ? 'border-brand font-medium text-brand'
                : 'border-transparent text-muted',
            )}
            onClick={() => setTab(value)}
          >
            {value === 'pending' ? `Waiting for you (${pendingCount})` : 'Answered'}
          </button>
        ))}
      </div>
      {error ? (
        <ErrorState error={error} onRetry={() => void reload()} />
      ) : loading && !data ? (
        <LoadingList />
      ) : items.length === 0 ? (
        <EmptyState
          title={tab === 'pending' ? 'No requests waiting' : 'Nothing answered yet'}
          action={
            tab === 'pending' ? (
              <Button asChild variant="outline">
                <Link href="/connections/new">Add a connection</Link>
              </Button>
            ) : undefined
          }
        >
          {tab === 'pending'
            ? 'When someone needs an introduction that one of your connections matches, it appears here.'
            : null}
        </EmptyState>
      ) : (
        <ul className="space-y-3">
          {items.map((request) => (
            <li key={request.id}>
              <RequestCard request={request} onChanged={reload} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
