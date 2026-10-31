'use client';

import Link from 'next/link';
import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { Pagination } from '@/components/pagination';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';
import type { NotificationItem, Paginated } from '@/lib/types';
import { errorMessage, useApi } from '@/lib/use-api';
import { cn, formatRelative } from '@/lib/utils';

export default function NotificationsPage() {
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useApi(
    () => api.get<Paginated<NotificationItem>>('/v1/notifications', { page, pageSize: 20 }),
    [page],
  );

  async function markRead(item: NotificationItem) {
    if (!item.readAt) await api.post(`/v1/notifications/${item.id}/read`);
  }

  async function markAll() {
    await api.post('/v1/notifications/read-all');
    await reload();
  }

  const hasUnread = data?.items.some((n) => !n.readAt);

  return (
    <>
      <PageHeader
        title="Notifications"
        actions={
          hasUnread ? (
            <Button variant="outline" size="sm" onClick={() => void markAll()}>
              Mark all as read
            </Button>
          ) : null
        }
      />
      {error ? <Alert tone="danger">{errorMessage(error)}</Alert> : null}
      {!loading && data?.items.length === 0 ? (
        <p className="text-muted">
          No notifications yet. Matches and introductions will appear here.
        </p>
      ) : null}
      <ul className="divide-y divide-line rounded-[var(--radius-panel)] border border-line bg-surface">
        {data?.items.map((item) => {
          const content = (
            <div className="flex gap-3 px-4 py-3.5">
              <span
                aria-hidden="true"
                className={cn(
                  'mt-2 size-2 shrink-0 rounded-full',
                  item.readAt ? 'bg-transparent' : 'bg-marigold',
                )}
              />
              <div className="min-w-0 flex-1">
                <p className={cn(!item.readAt && 'font-semibold')}>
                  {item.title}
                  {!item.readAt ? <span className="sr-only"> (unread)</span> : null}
                </p>
                <p className="text-muted">{item.body}</p>
                <p className="mt-1 text-sm text-muted">{formatRelative(item.createdAt)}</p>
              </div>
            </div>
          );
          return (
            <li key={item.id}>
              {item.data.href ? (
                <Link
                  href={item.data.href}
                  onClick={() => void markRead(item)}
                  className="block hover:bg-accent"
                >
                  {content}
                </Link>
              ) : (
                <button
                  type="button"
                  className="block w-full text-left hover:bg-accent"
                  onClick={() => void markRead(item).then(reload)}
                >
                  {content}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {data ? (
        <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
      ) : null}
    </>
  );
}
