'use client';

import type { IntroductionView } from '@rnp/shared';
import Link from 'next/link';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState, LoadingList } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';
import { describeTarget } from '@/lib/network';
import { useApi } from '@/lib/use-api';
import { formatRelative } from '@/lib/utils';

export default function ChatsPage() {
  const { data, error, loading, reload } = useApi(
    () => api.get<{ items: IntroductionView[] }>('/v1/introductions'),
    [],
  );

  return (
    <>
      <PageHeader
        title="Chats"
        description="A chat opens when a member accepts an ask. Only the two of you can read it."
      />
      {error ? (
        <ErrorState error={error} onRetry={() => void reload()} />
      ) : loading && !data ? (
        <LoadingList />
      ) : data && data.items.length === 0 ? (
        <EmptyState
          title="No chats yet"
          action={
            <Button asChild variant="outline">
              <Link href="/my-asks/new">Post an ask</Link>
            </Button>
          }
        >
          Chats appear when a member accepts your ask, or when you accept a request.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-line rounded-[var(--radius-panel)] border border-line bg-surface">
          {data?.items.map((intro) => (
            <li key={intro.id}>
              <Link
                href={`/chats/${intro.id}`}
                className="flex items-start gap-3 px-4 py-3 hover:bg-accent"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate font-medium">{intro.other.name}</p>
                    {intro.lastMessage ? (
                      <span className="shrink-0 text-sm text-muted">
                        {formatRelative(intro.lastMessage.createdAt)}
                      </span>
                    ) : null}
                  </div>
                  <p className="truncate text-sm text-muted">
                    {intro.role === 'ASKER' ? 'Introducing you: ' : 'Their ask: '}
                    {describeTarget(intro.target)}
                  </p>
                  <p className="mt-0.5 truncate text-[15px]">
                    {intro.lastMessage
                      ? `${intro.lastMessage.mine ? 'You: ' : ''}${intro.lastMessage.body}`
                      : 'No messages yet'}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {intro.unreadCount > 0 ? (
                    <span className="min-w-5 rounded-full bg-marigold px-1.5 text-center text-xs font-semibold leading-5 text-ink">
                      {intro.unreadCount}
                    </span>
                  ) : null}
                  {intro.status === 'CLOSED' ? <Badge>Closed</Badge> : null}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
