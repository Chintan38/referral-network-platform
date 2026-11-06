'use client';

import type { AskStatus, AskView } from '@rnp/shared';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { AskStatusBadge } from '@/components/network-bits';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState, LoadingList } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { api } from '@/lib/api-client';
import { daysFromNow, describeTarget } from '@/lib/network';
import { useApi } from '@/lib/use-api';

const FILTERS: Array<{ value: AskStatus | ''; label: string }> = [
  { value: '', label: 'All asks' },
  { value: 'OPEN', label: 'Looking for matches' },
  { value: 'MATCHED', label: 'Members asked' },
  { value: 'CLOSED', label: 'Closed' },
  { value: 'EXPIRED', label: 'Expired' },
];

export default function MyAsksPage() {
  const [status, setStatus] = useState<AskStatus | ''>('');
  const { data, error, loading, reload } = useApi(
    () => api.get<{ items: AskView[] }>('/v1/asks', { status }),
    [status],
  );

  return (
    <>
      <PageHeader
        title="My asks"
        description="Introductions you asked for. Members who can help are asked privately; you see who they are once they accept."
        actions={
          <Button asChild>
            <Link href="/my-asks/new">
              <Plus aria-hidden="true" /> Post an ask
            </Link>
          </Button>
        }
      />
      <div className="mb-4 max-w-xs">
        <label htmlFor="ask-filter" className="sr-only">
          Show
        </label>
        <Select
          id="ask-filter"
          value={status}
          onChange={(event) => setStatus(event.target.value as AskStatus | '')}
        >
          {FILTERS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </Select>
      </div>
      {error ? (
        <ErrorState error={error} onRetry={() => void reload()} />
      ) : loading && !data ? (
        <LoadingList />
      ) : data && data.items.length === 0 ? (
        <EmptyState
          title={status ? 'No asks with this status' : 'You have not posted an ask yet'}
          action={
            <Button asChild>
              <Link href="/my-asks/new">Post an ask</Link>
            </Button>
          }
        >
          Tell us the company, department and level you need to reach.
        </EmptyState>
      ) : (
        <ul className="space-y-3">
          {data?.items.map((ask) => (
            <li key={ask.id}>
              <Link
                href={`/my-asks/${ask.id}`}
                className="block rounded-[var(--radius-panel)] border border-line bg-surface p-4 hover:border-brand/50 sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="font-semibold">{describeTarget(ask)}</p>
                  <AskStatusBadge status={ask.status} />
                </div>
                <p className="mt-1 line-clamp-2 text-[15px] text-muted">{ask.purpose}</p>
                <p className="mt-3 text-sm text-muted">
                  {ask.matches.total} asked · {ask.matches.accepted} accepted
                  {ask.status === 'OPEN' || ask.status === 'MATCHED'
                    ? ` · expires ${daysFromNow(ask.expiresAt)}`
                    : ''}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
