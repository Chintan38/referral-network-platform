'use client';

import type { MemberConnectionView } from '@rnp/shared';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { PersonLine } from '@/components/network-bits';
import { PageHeader } from '@/components/page-header';
import { Avatar } from '@/components/people-bits';
import { EmptyState, ErrorState, LoadingList } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';
import { formatDate } from '@/lib/network';
import { errorMessage, useApi } from '@/lib/use-api';

function Row({ item, children }: { item: MemberConnectionView; children: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-panel)] border border-line bg-surface p-4">
      <div className="flex min-w-0 items-start gap-3">
        <Avatar name={item.other.name} photoUrl={item.other.photoUrl} />
        <div className="min-w-0">
          <PersonLine person={item.other} />
          {item.message ? (
            <p className="mt-1 whitespace-pre-line text-[15px]">“{item.message}”</p>
          ) : null}
          <p className="mt-1 text-sm text-muted">
            {item.status === 'ACCEPTED'
              ? `Connected ${formatDate(item.respondedAt ?? item.createdAt)}`
              : `Sent ${formatDate(item.createdAt)}`}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </li>
  );
}

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <section className="mb-8" aria-label={title}>
      <h2 className="mb-3 font-semibold">
        {title} <span className="text-muted">({count})</span>
      </h2>
      <ul className="space-y-3">{children}</ul>
    </section>
  );
}

/** Connection requests received and sent, and members you are connected with. */
export default function MemberConnectionsPage() {
  const { data, error, reload } = useApi(
    () => api.get<{ items: MemberConnectionView[] }>('/v1/member-connections'),
    [],
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function run(id: string, action: () => Promise<unknown>) {
    setBusy(id);
    setActionError(null);
    try {
      await action();
      await reload();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const items = data?.items ?? [];
  const received = items.filter((i) => i.status === 'PENDING' && i.direction === 'RECEIVED');
  const sent = items.filter((i) => i.status === 'PENDING' && i.direction === 'SENT');
  const connected = items.filter((i) => i.status === 'ACCEPTED');

  return (
    <>
      <PageHeader
        title="Member network"
        description="Members you are connected with see each other's private links. Find members to connect with in the member search."
        actions={
          <Button asChild variant="outline">
            <Link href="/people">Find members</Link>
          </Button>
        }
      />
      {actionError ? (
        <Alert tone="danger" className="mb-4">
          {actionError}
        </Alert>
      ) : null}
      {error ? (
        <ErrorState error={error} onRetry={() => void reload()} />
      ) : !data ? (
        <LoadingList rows={3} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No connections yet"
          action={
            <Button asChild>
              <Link href="/people">Find members</Link>
            </Button>
          }
        >
          Open a member profile and send a connection request.
        </EmptyState>
      ) : (
        <>
          <Section title="Requests for you" count={received.length}>
            {received.map((item) => (
              <Row key={item.id} item={item}>
                <Button
                  size="sm"
                  disabled={busy === item.id}
                  onClick={() =>
                    void run(item.id, () => api.post(`/v1/member-connections/${item.id}/accept`))
                  }
                >
                  Accept
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy === item.id}
                  onClick={() =>
                    void run(item.id, () => api.post(`/v1/member-connections/${item.id}/decline`))
                  }
                >
                  Decline
                </Button>
              </Row>
            ))}
          </Section>
          <Section title="Connected" count={connected.length}>
            {connected.map((item) => (
              <Row key={item.id} item={item}>
                <Button asChild variant="outline" size="sm">
                  <Link href={`/people/${item.other.userId}`}>View profile</Link>
                </Button>
              </Row>
            ))}
          </Section>
          <Section title="Requests you sent" count={sent.length}>
            {sent.map((item) => (
              <Row key={item.id} item={item}>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy === item.id}
                  onClick={() =>
                    void run(item.id, () => api.delete(`/v1/member-connections/${item.id}`))
                  }
                >
                  Cancel request
                </Button>
              </Row>
            ))}
          </Section>
        </>
      )}
    </>
  );
}
