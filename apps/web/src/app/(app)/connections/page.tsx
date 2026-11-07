'use client';

import type { ConnectionView, NetworkSummary } from '@rnp/shared';
import { Lock, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { CategorySelect } from '@/components/network-bits';
import { PageHeader } from '@/components/page-header';
import { Pagination } from '@/components/pagination';
import { EmptyState, ErrorState, LoadingList } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api-client';
import { useLookups } from '@/lib/lookups';
import type { Paginated } from '@/lib/types';
import { errorMessage, useApi } from '@/lib/use-api';

function title(connection: ConnectionView): string {
  return connection.contactName ?? connection.designation ?? 'Someone';
}

export default function ConnectionsPage() {
  const { lookups } = useLookups();
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState('');
  const [q, setQ] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const list = useApi(
    () =>
      api.get<Paginated<ConnectionView>>('/v1/connections', { q, categoryId, page, pageSize: 20 }),
    [q, categoryId, page],
  );
  const summary = useApi(() => api.get<NetworkSummary>('/v1/network/summary'), []);

  async function remove(connection: ConnectionView) {
    if (!window.confirm(`Remove ${title(connection)} at ${connection.company.name}?`)) return;
    setError(null);
    try {
      await api.delete(`/v1/connections/${connection.id}`);
      await Promise.all([list.reload(), summary.reload()]);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  function onSearch(event: FormEvent) {
    event.preventDefault();
    setQ(draft.trim());
    setPage(1);
  }

  const missing = summary.data ? summary.data.minConnectionsToAsk - summary.data.connections : 0;
  const filtered = Boolean(q || categoryId);

  return (
    <>
      <PageHeader
        title="My connections"
        description="People you know at companies. Only you see this list and their names."
        actions={
          <Button asChild>
            <Link href="/connections/new">
              <Plus aria-hidden="true" /> Add connection
            </Link>
          </Button>
        }
      />
      {missing > 0 ? (
        <Alert tone="info" className="mb-4">
          Add {missing} more {missing === 1 ? 'connection' : 'connections'} to post your own asks.
          Members who give get.
        </Alert>
      ) : null}
      {error ? (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      ) : null}
      <form
        onSubmit={onSearch}
        role="search"
        className="mb-5 grid gap-3 sm:grid-cols-[1fr_15rem_auto] sm:items-end"
      >
        <div className="space-y-1.5">
          <Label htmlFor="connection-q">Search</Label>
          <Input
            id="connection-q"
            placeholder="Company, designation, branch or address"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="connection-category">Company category</Label>
          <CategorySelect
            id="connection-category"
            lookups={lookups}
            anyLabel="All categories"
            value={categoryId}
            onChange={(event) => {
              setCategoryId(event.target.value);
              setPage(1);
            }}
          />
        </div>
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>
      {list.error ? (
        <ErrorState error={list.error} onRetry={() => void list.reload()} />
      ) : list.loading && !list.data ? (
        <LoadingList />
      ) : list.data && list.data.items.length === 0 ? (
        filtered ? (
          <EmptyState title="No connections match">Try another search or category.</EmptyState>
        ) : (
          <EmptyState
            title="No connections yet"
            action={
              <Button asChild>
                <Link href="/connections/new">Add your first connection</Link>
              </Button>
            }
          >
            Add people you know at companies. When someone needs an introduction there, you are
            asked whether you want to help. Who you know is never shown to anyone.
          </EmptyState>
        )
      ) : (
        <ul className="space-y-3">
          {list.data?.items.map((connection) => (
            <li
              key={connection.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-panel)] border border-line bg-surface p-4"
            >
              <div className="min-w-0">
                <p className="font-medium">
                  {title(connection)}
                  {connection.contactName && connection.designation ? (
                    <span className="font-normal text-muted"> · {connection.designation}</span>
                  ) : null}
                </p>
                <p className="text-[15px]">
                  {connection.company.name}
                  {connection.branch ? `, ${connection.branch}` : ''}
                  {connection.city ? ` · ${connection.city.name}` : ''}
                </p>
                {connection.department || connection.seniorityLevel ? (
                  <p className="text-sm text-muted">
                    {[connection.department?.name, connection.seniorityLevel?.name]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                ) : null}
                {connection.address ? (
                  <p className="text-sm text-muted">{connection.address}</p>
                ) : null}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {connection.category ? <Badge>{connection.category.name}</Badge> : null}
                  {connection.visibility === 'PRIVATE' ? (
                    <Badge>Private: not used for matching</Badge>
                  ) : (
                    <Badge tone="brand">Used for matching</Badge>
                  )}
                  {connection.listedInBrowse ? (
                    <Badge tone="success">Listed in Browse</Badge>
                  ) : null}
                  {connection.hasContactPhone ? (
                    <Badge tone="neutral">
                      <Lock className="mr-1 size-3" aria-hidden="true" /> Phone stored
                    </Badge>
                  ) : null}
                </div>
              </div>
              <div className="flex gap-2">
                <Button asChild variant="outline" size="sm">
                  <Link href={`/connections/${connection.id}`}>Edit</Link>
                </Button>
                <Button variant="ghost" size="sm" onClick={() => void remove(connection)}>
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {list.data ? (
        <Pagination
          page={list.data.page}
          pageSize={list.data.pageSize}
          total={list.data.total}
          onPage={setPage}
        />
      ) : null}
    </>
  );
}
