'use client';

import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';
import type { SessionItem } from '@/lib/types';
import { errorMessage, useApi } from '@/lib/use-api';
import { describeDevice, formatDateTime, formatRelative } from '@/lib/utils';

export default function SessionsPage() {
  const { data, error, reload } = useApi(
    () => api.get<{ items: SessionItem[] }>('/v1/auth/sessions'),
    [],
  );
  const others = data?.items.filter((s) => !s.current) ?? [];

  async function revoke(id: string) {
    await api.delete(`/v1/auth/sessions/${id}`);
    await reload();
  }

  async function revokeOthers() {
    await api.post('/v1/auth/sessions/revoke-others');
    await reload();
  }

  return (
    <>
      <PageHeader
        title="Sessions"
        description="Devices where you are signed in. Sign out of any device you do not recognise."
        actions={
          others.length > 0 ? (
            <Button variant="outline" size="sm" onClick={() => void revokeOthers()}>
              Sign out other devices
            </Button>
          ) : null
        }
      />
      {error ? <Alert tone="danger">{errorMessage(error)}</Alert> : null}
      <ul className="divide-y divide-line rounded-[var(--radius-panel)] border border-line bg-surface">
        {data?.items.map((session) => (
          <li
            key={session.id}
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
          >
            <div>
              <p className="font-medium">
                {describeDevice(session.userAgent)}{' '}
                {session.current ? <Badge tone="brand">This device</Badge> : null}
              </p>
              <p className="text-sm text-muted">
                Signed in {formatDateTime(session.signedInAt)}
                {session.lastUsedAt ? `, last active ${formatRelative(session.lastUsedAt)}` : ''}
                {session.ip ? `, IP ${session.ip}` : ''}
              </p>
            </div>
            {!session.current ? (
              <Button variant="outline" size="sm" onClick={() => void revoke(session.id)}>
                Sign out
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}
