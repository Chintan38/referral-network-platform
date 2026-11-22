'use client';

import { stateName, type OrderView } from '@rnp/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { OrderStatusBadge, TaxLines } from '@/components/billing/billing-bits';
import { PayOrder } from '@/components/billing/pay-order';
import { PageHeader } from '@/components/page-header';
import { ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';

/** One order: pay it, see its status, payments and invoice. */
export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const loaded = useApi(() => api.get<OrderView>(`/v1/payments/orders/${id}`), [id]);
  const [current, setCurrent] = useState<OrderView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const order = current ?? loaded.data;

  return (
    <>
      <PageHeader
        title={order ? `Order ${order.number}` : 'Order'}
        actions={
          <Button asChild variant="outline">
            <Link href="/billing">Plan and billing</Link>
          </Button>
        }
      />
      {loaded.error && !order ? (
        <ErrorState error={loaded.error} onRetry={() => void loaded.reload()} />
      ) : !order ? (
        <LoadingList rows={3} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-4">
            <Panel className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">{order.description}</span>
              <OrderStatusBadge status={order.status} />
            </Panel>
            {order.status === 'PAID' ? (
              <Alert tone="success">
                Paid
                {order.invoiceNumber
                  ? `. Invoice ${order.invoiceNumber} is in Plan and billing.`
                  : '.'}{' '}
                Your plan is active.
              </Alert>
            ) : order.status === 'AWAITING_APPROVAL' ? (
              <Alert>
                We received your payment details and are checking them. You will get an email when
                it is confirmed.
              </Alert>
            ) : order.status === 'PENDING' ? (
              <Panel>
                <PayOrder order={order} onDone={setCurrent} />
              </Panel>
            ) : null}
            {order.payments.length > 0 ? (
              <Panel className="space-y-2">
                <h2 className="font-semibold">Payments</h2>
                <ul className="space-y-1 text-sm">
                  {order.payments.map((p) => (
                    <li key={p.id}>
                      {new Date(p.createdAt).toLocaleString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}{' '}
                      · {p.method ?? p.provider} · {p.reference ?? '—'} ·{' '}
                      <strong>{p.status.toLowerCase()}</strong>
                      {p.rejectionReason ? ` (${p.rejectionReason})` : ''}
                    </li>
                  ))}
                </ul>
              </Panel>
            ) : null}
            {order.status === 'PENDING' ? (
              <Button
                variant="ghost"
                onClick={async () => {
                  setError(null);
                  try {
                    setCurrent(await api.post<OrderView>(`/v1/payments/orders/${order.id}/cancel`));
                  } catch (err) {
                    setError(errorMessage(err));
                  }
                }}
              >
                Cancel this order
              </Button>
            ) : null}
            {error ? <Alert tone="danger">{error}</Alert> : null}
          </div>
          <Panel className="space-y-3 lg:self-start">
            <TaxLines tax={order.tax} couponCode={order.couponCode} />
            <p className="text-xs text-muted">
              Billed to {order.billing.name}
              {order.billing.gstin ? ` (GSTIN ${order.billing.gstin})` : ''},{' '}
              {stateName(order.billing.state)}.
            </p>
          </Panel>
        </div>
      )}
    </>
  );
}
