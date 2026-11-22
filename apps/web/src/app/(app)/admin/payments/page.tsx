'use client';

/* eslint-disable @next/next/no-img-element */
import {
  MANUAL_METHOD_LABELS,
  ORDER_STATUS_LABELS,
  ORDER_STATUSES,
  formatRupees,
  stateName,
  type AdminOrderView,
  type ManualMethod,
  type OrderStatus,
} from '@rnp/shared';
import { useState } from 'react';
import { OrderStatusBadge, TaxLines } from '@/components/billing/billing-bits';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { EmptyState, ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import { errorMessage, useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

function OrderCard({
  order,
  onChange,
}: {
  order: AdminOrderView;
  onChange: (o: AdminOrderView) => void;
}) {
  const { can } = useAuth();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = order.payments.find((p) => p.status === 'PENDING');

  const act = async (path: string, body?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      onChange(await api.post<AdminOrderView>(path, body));
      setReason('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li>
      <Panel className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            <span className="font-medium">{order.number}</span> · {order.description} ·{' '}
            <strong>{formatRupees(order.tax.totalPaise)}</strong>
            <span className="block text-sm text-muted">
              {order.member.name} · billed to {order.billing.name}
              {order.billing.gstin ? ` (GSTIN ${order.billing.gstin})` : ''},{' '}
              {stateName(order.billing.state)} ·{' '}
              {new Date(order.createdAt).toLocaleString('en-IN', {
                timeZone: 'Asia/Kolkata',
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </span>
          </span>
          <OrderStatusBadge status={order.status} />
        </div>
        {pending ? (
          <div className="grid gap-3 rounded-md border border-line p-3 sm:grid-cols-[minmax(0,1fr)_auto]">
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt className="text-muted">Paid by</dt>
              <dd>{MANUAL_METHOD_LABELS[pending.method as ManualMethod] ?? pending.method}</dd>
              <dt className="text-muted">Reference</dt>
              <dd className="font-mono">{pending.reference}</dd>
              <dt className="text-muted">Amount due</dt>
              <dd>{formatRupees(pending.amountPaise)}</dd>
              {pending.note ? (
                <>
                  <dt className="text-muted">Note</dt>
                  <dd>{pending.note}</dd>
                </>
              ) : null}
            </dl>
            {pending.screenshotUrl ? (
              <a href={pending.screenshotUrl} target="_blank" rel="noreferrer">
                <img
                  src={pending.screenshotUrl}
                  alt="Payment screenshot"
                  className="h-28 rounded border border-line object-contain"
                />
              </a>
            ) : null}
            <div className="flex flex-wrap items-end gap-2 sm:col-span-2">
              <Button
                disabled={busy}
                onClick={() => void act(`/v1/admin/payments/payments/${pending.id}/approve`)}
              >
                Approve: activates the plan and issues the invoice
              </Button>
              <Input
                aria-label="Reason for rejecting"
                placeholder="Reason, e.g. no payment with this UTR"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="max-w-xs"
              />
              <Button
                variant="outline"
                disabled={busy || reason.trim().length < 3}
                onClick={() =>
                  void act(`/v1/admin/payments/payments/${pending.id}/reject`, {
                    reason: reason.trim(),
                  })
                }
              >
                Reject
              </Button>
            </div>
          </div>
        ) : null}
        <details>
          <summary className="cursor-pointer text-sm text-muted">Amounts and payments</summary>
          <div className="mt-2 grid gap-4 sm:grid-cols-2">
            <TaxLines tax={order.tax} couponCode={order.couponCode} />
            <ul className="space-y-1 text-sm">
              {order.payments.map((p) => (
                <li key={p.id}>
                  {p.provider} · {p.method ?? '—'} · {p.reference ?? '—'} ·{' '}
                  <strong>{p.status.toLowerCase()}</strong>
                  {p.rejectionReason ? ` (${p.rejectionReason})` : ''}
                </li>
              ))}
            </ul>
          </div>
        </details>
        {order.status === 'PAID' && can('payments.manage') ? (
          <div className="flex flex-wrap items-end gap-2">
            <Input
              aria-label="Reason for the refund"
              placeholder="Reason for the refund"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="max-w-xs"
            />
            <Button
              variant="outline"
              disabled={busy || reason.trim().length < 3}
              onClick={() => {
                if (window.confirm(`Refund ${order.number}? The plan ends now.`))
                  void act(`/v1/admin/payments/orders/${order.id}/refund`, {
                    reason: reason.trim(),
                  });
              }}
            >
              Refund
            </Button>
          </div>
        ) : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </Panel>
    </li>
  );
}

function PaymentsAdmin() {
  const [status, setStatus] = useState<OrderStatus | ''>('AWAITING_APPROVAL');
  const orders = useApi(
    () =>
      api.get<{ items: AdminOrderView[] }>(
        '/v1/admin/payments/orders',
        status ? { status } : undefined,
      ),
    [status],
  );
  const [overrides, setOverrides] = useState<Record<string, AdminOrderView>>({});
  const items = (orders.data?.items ?? []).map((o) => overrides[o.id] ?? o);
  return (
    <>
      <PageHeader
        title="Payments"
        description="Check manual payments (bank transfer, UPI, cash, cheque) and approve or reject them. Approving activates the plan and issues the GST invoice."
      />
      <div role="group" aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        {(
          [
            'AWAITING_APPROVAL',
            ...ORDER_STATUSES.filter((s) => s !== 'AWAITING_APPROVAL'),
            '',
          ] as const
        ).map((s) => (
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
            {s ? ORDER_STATUS_LABELS[s] : 'All'}
          </button>
        ))}
      </div>
      {orders.error ? (
        <ErrorState error={orders.error} onRetry={() => void orders.reload()} />
      ) : !orders.data ? (
        <LoadingList rows={3} />
      ) : items.length === 0 ? (
        <EmptyState
          title={status === 'AWAITING_APPROVAL' ? 'No payments to check' : 'No orders here'}
        />
      ) : (
        <ul className="space-y-3">
          {items.map((o) => (
            <OrderCard
              key={o.id}
              order={o}
              onChange={(next) => setOverrides((m) => ({ ...m, [next.id]: next }))}
            />
          ))}
        </ul>
      )}
    </>
  );
}

export default function AdminPaymentsPage() {
  return (
    <RequirePermission permission="payments.approve">
      <PaymentsAdmin />
    </RequirePermission>
  );
}
