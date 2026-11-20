'use client';

import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { Pagination } from '@/components/pagination';
import { RequirePermission } from '@/components/require-permission';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableHead, TableRow, Td, Th } from '@/components/ui/table';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import type { ConsumptionItem, Paginated } from '@/lib/types';
import { errorMessage, useApi } from '@/lib/use-api';
import { formatDateTime } from '@/lib/utils';

const TONE = {
  PENDING: 'neutral',
  PROCESSING: 'brand',
  SUCCEEDED: 'success',
  FAILED: 'danger',
} as const;

function EventDeliveries() {
  const { can } = useAuth();
  const [status, setStatus] = useState('FAILED');
  const [page, setPage] = useState(1);
  const [actionError, setActionError] = useState<string | null>(null);
  const { data, error, reload } = useApi(
    () =>
      api.get<Paginated<ConsumptionItem> & { counts: Record<string, number> }>(
        '/v1/admin/events/consumptions',
        {
          status,
          page,
          pageSize: 25,
        },
      ),
    [status, page],
  );

  async function retry(id: string) {
    setActionError(null);
    try {
      await api.post(`/v1/admin/events/consumptions/${id}/retry`);
      await reload();
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }

  return (
    <>
      <PageHeader
        title="Event deliveries"
        description="Modules react to events such as a new registration. Failed deliveries are retried automatically, then listed here."
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select
          aria-label="Filter by status"
          className="max-w-[12rem]"
          value={status}
          onChange={(e) => {
            setPage(1);
            setStatus(e.target.value);
          }}
        >
          <option value="">All</option>
          <option value="FAILED">Failed</option>
          <option value="PENDING">Pending</option>
          <option value="PROCESSING">Processing</option>
          <option value="SUCCEEDED">Succeeded</option>
        </Select>
        {data ? (
          <p className="text-sm text-muted">
            {Object.entries(data.counts)
              .map(([key, value]) => `${value} ${key.toLowerCase()}`)
              .join(', ') || 'No deliveries yet'}
          </p>
        ) : null}
      </div>
      {error ? <Alert tone="danger">{errorMessage(error)}</Alert> : null}
      {actionError ? (
        <Alert tone="danger" className="mb-3">
          {actionError}
        </Alert>
      ) : null}
      <div className="rounded-[var(--radius-panel)] border border-line bg-surface">
        <Table>
          <TableHead>
            <TableRow>
              <Th>Event</Th>
              <Th>Consumer</Th>
              <Th>Status</Th>
              <Th>Attempts</Th>
              <Th>Last error</Th>
              <Th>Updated</Th>
              <Th />
            </TableRow>
          </TableHead>
          <TableBody>
            {data?.items.map((item) => (
              <TableRow key={item.id}>
                <Td className="font-medium">{item.event.name}</Td>
                <Td className="text-sm">{item.consumer}</Td>
                <Td>
                  <Badge tone={TONE[item.status]}>{item.status.toLowerCase()}</Badge>
                </Td>
                <Td>{item.attempts}</Td>
                <Td className="max-w-xs text-sm text-danger">{item.lastError ?? ''}</Td>
                <Td className="whitespace-nowrap text-sm text-muted">
                  {formatDateTime(item.updatedAt)}
                </Td>
                <Td className="text-right">
                  {item.status === 'FAILED' && can('event.manage') ? (
                    <Button size="sm" variant="outline" onClick={() => void retry(item.id)}>
                      Retry
                    </Button>
                  ) : null}
                </Td>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {data && data.items.length === 0 ? (
          <p className="px-4 py-6 text-muted">Nothing here.</p>
        ) : null}
      </div>
      {data ? (
        <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
      ) : null}
    </>
  );
}

export default function EventsPage() {
  return (
    <RequirePermission permission="event.read">
      <EventDeliveries />
    </RequirePermission>
  );
}
