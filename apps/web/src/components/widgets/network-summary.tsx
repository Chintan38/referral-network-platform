'use client';

import type { NetworkSummary } from '@rnp/shared';
import Link from 'next/link';
import { ErrorState, LoadingList } from '../states';
import { Button } from '../ui/button';
import { api } from '@/lib/api-client';
import { useApi } from '@/lib/use-api';

function Stat({ href, value, label }: { href: string; value: number; label: string }) {
  return (
    <Link
      href={href}
      className="rounded-[var(--radius-control)] border border-line px-3 py-3 hover:border-brand/50"
    >
      <span className="block text-2xl font-semibold">{value}</span>
      <span className="text-sm text-muted">{label}</span>
    </Link>
  );
}

/** Dashboard widget of the network module (component key "network.summary"). */
export function NetworkSummaryWidget() {
  const { data, error, reload } = useApi(() => api.get<NetworkSummary>('/v1/network/summary'), []);
  if (error) return <ErrorState error={error} onRetry={() => void reload()} />;
  if (!data) return <LoadingList rows={1} />;
  const missing = Math.max(0, data.minConnectionsToAsk - data.connections);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat href="/connections" value={data.connections} label="Connections" />
        <Stat href="/my-asks" value={data.openAsks} label="Open asks" />
        <Stat href="/requests" value={data.pendingRequests} label="Requests waiting" />
        <Stat href="/chats" value={data.unreadMessages} label="Unread messages" />
      </div>
      {missing > 0 ? (
        <div className="rounded-[var(--radius-control)] bg-accent p-3 text-[15px]">
          <p>
            Add {missing} more {missing === 1 ? 'connection' : 'connections'} to post asks (
            {data.connections} of {data.minConnectionsToAsk}).
          </p>
          <div
            className="mt-2 h-2 overflow-hidden rounded-full bg-line"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={data.minConnectionsToAsk}
            aria-valuenow={data.connections}
            aria-label="Connections added"
          >
            <div
              className="h-full bg-brand"
              style={{
                width: `${Math.min(100, (data.connections / Math.max(1, data.minConnectionsToAsk)) * 100)}%`,
              }}
            />
          </div>
          <Button asChild size="sm" className="mt-3">
            <Link href="/connections/new">Add a connection</Link>
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm">
            <Link href="/my-asks/new">Post an ask</Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href="/connections/new">Add a connection</Link>
          </Button>
        </div>
      )}
    </div>
  );
}
