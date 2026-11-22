'use client';

/* eslint-disable @next/next/no-img-element */
import { MANUAL_METHOD_LABELS, type ManualMethod, type OrderView } from '@rnp/shared';
import { Upload } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { QrImage } from '@/components/card/card-sections';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api-client';
import { errorMessage } from '@/lib/use-api';

interface RazorpayResponse {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, cb: () => void) => void;
    };
  }
}

const CHECKOUT_JS = 'https://checkout.razorpay.com/v1/checkout.js';

function loadRazorpay(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = CHECKOUT_JS;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error('Could not load the payment window. Check your connection.'));
    document.body.appendChild(script);
  });
}

function ManualPayment({ order, onDone }: { order: OrderView; onDone: (o: OrderView) => void }) {
  const next = order.next.type === 'manual' ? order.next : null;
  const [method, setMethod] = useState<ManualMethod>('UPI');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [shot, setShot] = useState<{ fileId: string; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!next) return null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onDone(
        await api.post<OrderView>(`/v1/payments/orders/${order.id}/manual`, {
          method,
          reference: reference.trim(),
          ...(shot ? { screenshotFileId: shot.fileId } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const rejected = order.payments.filter((p) => p.status === 'REJECTED').at(-1);
  return (
    <div className="space-y-4">
      {rejected ? (
        <Alert tone="danger">
          We could not confirm your last payment ({rejected.reference}): {rejected.rejectionReason}.
          Send the details again below.
        </Alert>
      ) : null}
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
        <div className="space-y-2">
          <h3 className="font-semibold">How to pay</h3>
          <p className="whitespace-pre-line text-sm">{next.instructions}</p>
          <p className="text-sm">
            Use <strong>{order.number}</strong> as the payment note.
          </p>
        </div>
        {next.upi ? (
          <div className="text-center text-sm">
            <QrImage value={next.upi.url} label={`UPI QR code for ${next.upi.id}`} />
            <p className="mt-1">
              UPI: <strong>{next.upi.id}</strong>
            </p>
            <a className="underline md:hidden" href={next.upi.url}>
              Pay with a UPI app
            </a>
          </div>
        ) : null}
      </div>
      <form
        className="space-y-3 rounded-[var(--radius-panel)] border border-line p-4"
        onSubmit={(e) => void submit(e)}
      >
        <h3 className="font-semibold">After paying, tell us the reference</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="pay-method">Paid by</Label>
            <Select
              id="pay-method"
              value={method}
              onChange={(e) => setMethod(e.target.value as ManualMethod)}
            >
              {next.methods.map((m) => (
                <option key={m} value={m}>
                  {MANUAL_METHOD_LABELS[m]}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pay-ref">
              {method === 'CHEQUE'
                ? 'Cheque number'
                : method === 'CASH'
                  ? 'Receipt number'
                  : 'UTR or transaction id'}
            </Label>
            <Input
              id="pay-ref"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              required
              minLength={3}
              maxLength={80}
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <span className="text-sm font-medium">Screenshot (optional)</span>
          <div className="flex items-center gap-3">
            <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-sm font-medium hover:bg-accent">
              <Upload className="size-4" aria-hidden="true" /> {shot ? 'Replace' : 'Upload'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  try {
                    const form = new FormData();
                    form.append('file', file, file.name);
                    setShot(
                      await api.request<{ fileId: string; url: string }>(
                        'POST',
                        '/v1/payments/uploads',
                        { form },
                      ),
                    );
                  } catch (err) {
                    setError(errorMessage(err));
                  }
                }}
              />
            </label>
            {shot ? (
              <img
                src={shot.url}
                alt="Payment screenshot"
                className="h-12 rounded border border-line"
              />
            ) : null}
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pay-note">Note (optional)</Label>
          <Textarea
            id="pay-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            className="min-h-16"
          />
        </div>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Button type="submit" disabled={busy || reference.trim().length < 3}>
          {busy ? 'Sending…' : 'I have paid'}
        </Button>
      </form>
    </div>
  );
}

function OnlinePayment({ order, onDone }: { order: OrderView; onDone: (o: OrderView) => void }) {
  const next = order.next.type === 'razorpay' ? order.next : null;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void loadRazorpay().catch((err: Error) => setError(err.message));
  }, []);
  if (!next) return null;

  const open = async () => {
    setError(null);
    try {
      await loadRazorpay();
      const rzp = new window.Razorpay!({
        key: next.keyId,
        order_id: next.orderId,
        amount: next.amountPaise,
        currency: 'INR',
        name: order.description,
        description: order.number,
        prefill: { name: next.name, ...(next.email ? { email: next.email } : {}) },
        handler: async (res: RazorpayResponse) => {
          setBusy(true);
          try {
            onDone(
              await api.post<OrderView>(`/v1/payments/orders/${order.id}/razorpay/verify`, {
                razorpayOrderId: res.razorpay_order_id,
                razorpayPaymentId: res.razorpay_payment_id,
                razorpaySignature: res.razorpay_signature,
              }),
            );
          } catch (err) {
            setError(
              `${errorMessage(err)} If money left your account, it will be confirmed automatically.`,
            );
          } finally {
            setBusy(false);
          }
        },
      });
      rzp.on('payment.failed', () =>
        setError('The payment did not go through. Try again or choose another way to pay.'),
      );
      rzp.open();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <div className="space-y-3">
      <Button onClick={() => void open()} disabled={busy}>
        {busy ? 'Confirming…' : 'Pay online'}
      </Button>
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </div>
  );
}

/** The payment step of an unpaid order, by provider. */
export function PayOrder({ order, onDone }: { order: OrderView; onDone: (o: OrderView) => void }) {
  if (order.next.type === 'manual') return <ManualPayment order={order} onDone={onDone} />;
  if (order.next.type === 'razorpay') return <OnlinePayment order={order} onDone={onDone} />;
  if (order.next.type === 'redirect') {
    const url = order.next.url;
    return (
      <div className="space-y-2">
        <p className="text-sm text-muted">
          You will pay on the provider&apos;s page and come back here.
        </p>
        <Button onClick={() => window.location.assign(url)}>Continue to payment</Button>
      </div>
    );
  }
  return null;
}
