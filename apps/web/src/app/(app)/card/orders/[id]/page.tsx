'use client';

import type { CardOrderView } from '@rnp/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { OrderDetails } from '@/components/card/order-details';
import { PageHeader } from '@/components/page-header';
import { ErrorState, LoadingList } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';

/** One of my physical card orders. */
export default function CardOrderPage() {
  const { id } = useParams<{ id: string }>();
  const order = useApi(() => api.get<CardOrderView>(`/v1/cards/orders/${id}`), [id]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <>
      <PageHeader
        title={order.data ? `Order ${order.data.reference}` : 'Order'}
        actions={
          <Button asChild variant="outline">
            <Link href="/card/orders">All orders</Link>
          </Button>
        }
      />
      {error ? (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      ) : null}
      {order.error ? (
        <ErrorState error={order.error} onRetry={() => void order.reload()} />
      ) : !order.data ? (
        <LoadingList rows={3} />
      ) : (
        <OrderDetails
          order={order.data}
          onNfcChange={async (nfcId, change) => {
            await api.patch(`/v1/cards/nfc/${nfcId}`, change);
            await order.reload();
          }}
          extra={
            order.data.status === 'AWAITING_PAYMENT' || order.data.status === 'DRAFT' ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                {order.data.status === 'AWAITING_PAYMENT' ? (
                  <Button asChild>
                    <Link href={`/checkout?item=CARD_ORDER&key=${order.data.id}`}>Pay now</Link>
                  </Button>
                ) : (
                  <p className="text-sm text-muted">
                    Our team will contact you to complete payment.
                  </p>
                )}
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={async () => {
                    if (!window.confirm('Cancel this order?')) return;
                    setBusy(true);
                    setError(null);
                    try {
                      await api.post(`/v1/cards/orders/${id}/cancel`);
                      await order.reload();
                    } catch (err) {
                      setError(errorMessage(err));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Cancel order
                </Button>
              </div>
            ) : null
          }
        />
      )}
    </>
  );
}
