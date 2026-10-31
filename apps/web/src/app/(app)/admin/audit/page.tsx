'use client';

import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { Pagination } from '@/components/pagination';
import { RequirePermission } from '@/components/require-permission';
import { Alert } from '@/components/ui/alert';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableHead, TableRow, Td, Th } from '@/components/ui/table';
import { api } from '@/lib/api-client';
import type { AuditItem, Paginated } from '@/lib/types';
import { errorMessage, useApi } from '@/lib/use-api';
import { formatDateTime } from '@/lib/utils';

function AuditLog() {
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);
  const { data, error } = useApi(
    () => api.get<Paginated<AuditItem>>('/v1/admin/audit-logs', { action, page, pageSize: 50 }),
    [action, page],
  );

  return (
    <>
      <PageHeader
        title="Audit log"
        description="Every administrative and security action, newest first. Entries cannot be edited or deleted."
      />
      <Input
        type="search"
        className="mb-4 max-w-xs"
        placeholder="Filter by action, for example user."
        aria-label="Filter by action"
        value={action}
        onChange={(e) => {
          setPage(1);
          setAction(e.target.value);
        }}
      />
      {error ? <Alert tone="danger">{errorMessage(error)}</Alert> : null}
      <div className="rounded-[var(--radius-panel)] border border-line bg-surface">
        <Table>
          <TableHead>
            <TableRow>
              <Th>When</Th>
              <Th>Action</Th>
              <Th>By</Th>
              <Th>Target</Th>
              <Th>Details</Th>
            </TableRow>
          </TableHead>
          <TableBody>
            {data?.items.map((entry) => (
              <TableRow key={entry.id}>
                <Td className="whitespace-nowrap text-sm">{formatDateTime(entry.createdAt)}</Td>
                <Td className="font-medium">{entry.action}</Td>
                <Td className="text-sm">{entry.actor?.email ?? 'System'}</Td>
                <Td className="text-sm text-muted">
                  {entry.entityType ? `${entry.entityType} ${entry.entityId ?? ''}` : '—'}
                </Td>
                <Td>
                  <code
                    className="block max-w-md truncate text-xs text-muted"
                    title={JSON.stringify(entry.metadata)}
                  >
                    {JSON.stringify(entry.metadata)}
                  </code>
                </Td>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {data && data.items.length === 0 ? (
          <p className="px-4 py-6 text-muted">No entries match.</p>
        ) : null}
      </div>
      {data ? (
        <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
      ) : null}
    </>
  );
}

export default function AuditPage() {
  return (
    <RequirePermission permission="audit.read">
      <AuditLog />
    </RequirePermission>
  );
}
