'use client';

import { TICKET_CATEGORY_LABELS, type SupportTicketView, type TicketStatus } from '@rnp/shared';
import Link from 'next/link';
import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { Pagination } from '@/components/pagination';
import { RequirePermission } from '@/components/require-permission';
import { EmptyState, ErrorState, LoadingList } from '@/components/states';
import { TICKET_STATUS } from '@/components/support-thread';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';
import type { Paginated } from '@/lib/types';
import { useApi } from '@/lib/use-api';
import { formatRelative } from '@/lib/utils';

function SupportQueue() {
  const [status, setStatus] = useState<TicketStatus>('OPEN');
  const [page, setPage] = useState(1);
  const { data, error, reload } = useApi(
    () =>
      api.get<Paginated<SupportTicketView>>('/v1/admin/support/tickets', {
        status,
        page,
        pageSize: 20,
      }),
    [status, page],
  );
  return (
    <>
      <PageHeader
        title="Support tickets"
        description="Open tickets wait for an answer, oldest first. Members see answers from the support team."
      />
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Show tickets">
        {(['OPEN', 'ANSWERED', 'CLOSED'] as const).map((s) => (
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
            {TICKET_STATUS[s].label}
          </Button>
        ))}
      </div>
      {error ? (
        <ErrorState error={error} onRetry={() => void reload()} />
      ) : !data ? (
        <LoadingList rows={3} />
      ) : data.items.length === 0 ? (
        <EmptyState title="No tickets here" />
      ) : (
        <ul className="divide-y divide-line rounded-[var(--radius-panel)] border border-line bg-surface">
          {data.items.map((t) => (
            <li key={t.id}>
              <Link
                href={`/admin/support/${t.id}`}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-accent"
              >
                <span className="min-w-0">
                  <span className="block font-medium">{t.subject}</span>
                  <span className="text-sm text-muted">
                    {t.member.name} · {TICKET_CATEGORY_LABELS[t.category]}
                  </span>
                </span>
                <span className="flex items-center gap-2 text-sm text-muted">
                  {formatRelative(t.lastMessageAt)}
                  <Badge tone={TICKET_STATUS[t.status].tone}>{TICKET_STATUS[t.status].label}</Badge>
                </span>
              </Link>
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

export default function AdminSupportPage() {
  return (
    <RequirePermission permission="admin.support">
      <SupportQueue />
    </RequirePermission>
  );
}
