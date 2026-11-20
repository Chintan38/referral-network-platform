'use client';

import {
  CARD_ORDER_STATUS_LABELS,
  CARD_ORDER_TRANSITIONS,
  type AdminCardOrderView,
  type CardOrderStatus,
} from '@rnp/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { OrderDetails } from '@/components/card/order-details';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';

const ACTION_LABELS: Partial<Record<CardOrderStatus, string>> = {
  AWAITING_PAYMENT: 'Ask for payment',
  PAID: 'Mark paid',
  IN_PRODUCTION: 'Send to printing (creates NFC chips)',
  SHIPPED: 'Mark shipped',
  DELIVERED: 'Mark delivered',
  CANCELLED: 'Cancel order',
};

function Actions({
  order,
  onDone,
}: {
  order: AdminCardOrderView;
  onDone: (o: AdminCardOrderView) => void;
}) {
  const [tracking, setTracking] = useState(order.tracking ?? '');
  const [note, setNote] = useState('');
  const [adminNote, setAdminNote] = useState(order.adminNote ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const next = CARD_ORDER_TRANSITIONS[order.status];

  async function update(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      onDone(await api.patch<AdminCardOrderView>(`/v1/admin/card-orders/${order.id}`, body));
      setNote('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel className="space-y-4">
      <h2 className="font-semibold">Update the order</h2>
      <p className="text-sm">
        Ordered by <span className="font-medium">{order.member.name}</span>
        {order.member.companyName ? `, ${order.member.companyName}` : ''}.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="tracking">Courier tracking number</Label>
          <Input
            id="tracking"
            value={tracking}
            onChange={(e) => setTracking(e.target.value)}
            maxLength={120}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="note">Note for the member (with the next step)</Label>
          <Input id="note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </div>
      </div>
      {next.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {next.map((s) => (
            <Button
              key={s}
              variant={s === 'CANCELLED' ? 'outline' : 'default'}
              disabled={busy}
              onClick={() => {
                if (s === 'CANCELLED' && !window.confirm('Cancel this order?')) return;
                void update({
                  status: s,
                  ...(tracking.trim() ? { tracking: tracking.trim() } : {}),
                  ...(note.trim() ? { note: note.trim() } : {}),
                });
              }}
            >
              {ACTION_LABELS[s] ?? CARD_ORDER_STATUS_LABELS[s]}
            </Button>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted">
          This order is {CARD_ORDER_STATUS_LABELS[order.status].toLowerCase()}.
        </p>
      )}
      <form
        className="space-y-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void update({ adminNote, tracking });
        }}
      >
        <Label htmlFor="admin-note">Internal note (admins only)</Label>
        <Textarea
          id="admin-note"
          value={adminNote}
          onChange={(e) => setAdminNote(e.target.value)}
          maxLength={2000}
        />
        <Button type="submit" variant="outline" size="sm" disabled={busy}>
          Save notes and tracking
        </Button>
      </form>
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </Panel>
  );
}

function OrderAdmin() {
  const { id } = useParams<{ id: string }>();
  const order = useApi(() => api.get<AdminCardOrderView>(`/v1/admin/card-orders/${id}`), [id]);
  const [current, setCurrent] = useState<AdminCardOrderView | null>(null);
  const data = current ?? order.data;
  return (
    <>
      <PageHeader
        title={data ? `Order ${data.reference}` : 'Order'}
        actions={
          <Button asChild variant="outline">
            <Link href="/admin/card-orders">All orders</Link>
          </Button>
        }
      />
      {order.error ? (
        <ErrorState error={order.error} onRetry={() => void order.reload()} />
      ) : !data ? (
        <LoadingList rows={3} />
      ) : (
        <OrderDetails
          order={data}
          admin
          onNfcChange={async (nfcId, change) => {
            await api.patch(`/v1/admin/nfc-cards/${nfcId}`, change);
            setCurrent(await api.get<AdminCardOrderView>(`/v1/admin/card-orders/${id}`));
          }}
          extra={<Actions key={data.updatedAt} order={data} onDone={setCurrent} />}
        />
      )}
    </>
  );
}

export default function AdminCardOrderPage() {
  return (
    <RequirePermission permission="cards.orders.manage">
      <OrderAdmin />
    </RequirePermission>
  );
}
