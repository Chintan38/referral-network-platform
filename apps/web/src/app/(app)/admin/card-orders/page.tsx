'use client';

import {
  CARD_ORDER_KIND_LABELS,
  CARD_ORDER_STATUS_LABELS,
  CARD_ORDER_STATUSES,
  type AdminCardOrderView,
  type CardOrderStatus,
} from '@rnp/shared';
import Link from 'next/link';
import { useState } from 'react';
import { OrderStatusBadge, rupees } from '@/components/card/nfc-list';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { EmptyState, ErrorState, LoadingList } from '@/components/states';
import { api } from '@/lib/api-client';
import { useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

function OrdersAdmin() {
  const [status, setStatus] = useState<CardOrderStatus | ''>('AWAITING_PAYMENT');
  const orders = useApi(
    () =>
      api.get<{ items: AdminCardOrderView[] }>(
        '/v1/admin/card-orders',
        status ? { status } : undefined,
      ),
    [status],
  );
  return (
    <>
      <PageHeader
        title="Card orders"
        description="NFC, metal and embossed card orders: confirm payment, send to printing, ship and deliver."
      />
      <div role="group" aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        {(['', ...CARD_ORDER_STATUSES.filter((s) => s !== 'DRAFT')] as const).map((s) => (
          <button
            key={s || 'all'}
            type="button"
            aria-pressed={status === s}
            onClick={() => setStatus(s)}
            className={cn(
              'h-9 rounded-full border px-4 text-sm font-medium',
              status === s ? 'border-brand bg-brand text-white' : 'border-line bg-surface',
            )}
          >
            {s ? CARD_ORDER_STATUS_LABELS[s] : 'All'}
          </button>
        ))}
      </div>
      {orders.error ? (
        <ErrorState error={orders.error} onRetry={() => void orders.reload()} />
      ) : !orders.data ? (
        <LoadingList rows={3} />
      ) : orders.data.items.length === 0 ? (
        <EmptyState title="No orders here" />
      ) : (
        <ul className="space-y-2">
          {orders.data.items.map((o) => (
            <li key={o.id}>
              <Link
                href={`/admin/card-orders/${o.id}`}
                className="block rounded-[var(--radius-panel)] border border-line bg-surface p-4 hover:bg-accent"
              >
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    {o.reference} · {o.member.name}
                  </span>
                  <OrderStatusBadge status={o.status} />
                </span>
                <span className="mt-1 block text-sm text-muted">
                  {o.quantity} × {CARD_ORDER_KIND_LABELS[o.kind]} · {rupees(o.amountPaise)}
                  {o.organization ? ` · ${o.organization.name}` : ''} ·{' '}
                  {new Date(o.createdAt).toLocaleDateString('en-IN')}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function AdminCardOrdersPage() {
  return (
    <RequirePermission permission="cards.orders.manage">
      <OrdersAdmin />
    </RequirePermission>
  );
}
