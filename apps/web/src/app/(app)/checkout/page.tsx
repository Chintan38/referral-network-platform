'use client';

import { INDIAN_STATES, billingDetailsSchema, type OrderView, type QuoteView } from '@rnp/shared';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { TaxLines } from '@/components/billing/billing-bits';
import { PageHeader } from '@/components/page-header';
import { ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import { errorMessage, useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

function Checkout() {
  const params = useSearchParams();
  const itemType = (params.get('item') ?? 'PLAN') as 'PLAN' | 'CREDITS' | 'CARD_ORDER';
  const itemKey = params.get('key') ?? params.get('plan') ?? '';
  const router = useRouter();
  const { me } = useAuth();
  const [name, setName] = useState(me?.profile?.fullName ?? '');
  const [state, setState] = useState('24');
  const [gstin, setGstin] = useState('');
  const [address, setAddress] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [coupon, setCoupon] = useState('');
  const [provider, setProvider] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const quote = useApi(
    () =>
      api.post<QuoteView>('/v1/payments/quote', {
        itemType,
        itemKey,
        state,
        ...(coupon ? { couponCode: coupon } : {}),
      }),
    [itemType, itemKey, state, coupon],
  );
  const q = quote.data;
  const chosen = q?.providers.find((p) => p.key === provider)
    ? provider
    : (q?.providers[0]?.key ?? '');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const billing = {
      name: name.trim(),
      state,
      ...(gstin.trim() ? { gstin: gstin.trim().toUpperCase() } : {}),
      ...(address.trim() ? { address: address.trim() } : {}),
    };
    const parsed = billingDetailsSchema.safeParse(billing);
    if (!parsed.success) {
      setError(
        parsed.error.issues.map((i) => `${i.path.join('.') || 'billing'}: ${i.message}`).join('. '),
      );
      return;
    }
    setBusy(true);
    try {
      const order = await api.post<OrderView>('/v1/payments/orders', {
        itemType,
        itemKey,
        billing: parsed.data,
        provider: chosen,
        ...(coupon ? { couponCode: coupon } : {}),
      });
      router.push(`/billing/orders/${order.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  if (!itemKey)
    return (
      <Alert tone="warning">
        Choose a plan first on{' '}
        <Link className="underline" href="/billing">
          Plan and billing
        </Link>
        .
      </Alert>
    );
  if (quote.error && !q)
    return <ErrorState error={quote.error} onRetry={() => void quote.reload()} />;
  if (!q) return <LoadingList rows={3} />;

  return (
    <form
      className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]"
      onSubmit={(e) => void submit(e)}
    >
      <div className="space-y-4">
        <Panel className="space-y-4">
          <h2 className="font-semibold">Billing details</h2>
          <p className="text-sm text-muted">
            These appear on your GST invoice. Add a GSTIN to claim input tax credit.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="bill-name">Name or business name</Label>
              <Input
                id="bill-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                minLength={2}
                maxLength={120}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bill-state">State (place of supply)</Label>
              <Select id="bill-state" value={state} onChange={(e) => setState(e.target.value)}>
                {INDIAN_STATES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bill-gstin">GSTIN (optional)</Label>
              <Input
                id="bill-gstin"
                value={gstin}
                onChange={(e) => setGstin(e.target.value.toUpperCase())}
                maxLength={15}
                placeholder="24ABCDE1234F1Z5"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bill-address">Address (optional)</Label>
              <Input
                id="bill-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                maxLength={300}
              />
            </div>
          </div>
        </Panel>
        <Panel className="space-y-3">
          <h2 className="font-semibold">How would you like to pay?</h2>
          {q.providers.length === 0 ? (
            <Alert tone="warning">
              No way to pay is switched on right now. Please contact support.
            </Alert>
          ) : (
            <div role="radiogroup" aria-label="Payment method" className="grid gap-2">
              {q.providers.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  role="radio"
                  aria-checked={chosen === p.key}
                  onClick={() => setProvider(p.key)}
                  className={cn(
                    'rounded-[var(--radius-panel)] border-2 p-3 text-left',
                    chosen === p.key ? 'border-brand bg-brand/5' : 'border-line bg-surface',
                  )}
                >
                  <span className="block font-medium">{p.label}</span>
                  <span className="block text-sm text-muted">{p.description}</span>
                </button>
              ))}
            </div>
          )}
        </Panel>
      </div>
      <div className="space-y-4 lg:sticky lg:top-4 lg:self-start">
        <Panel className="space-y-4">
          <div>
            <h2 className="font-semibold">{q.item.name}</h2>
            <p className="text-sm text-muted">{q.item.description}</p>
          </div>
          <div className="flex gap-2">
            <Input
              aria-label="Coupon code"
              placeholder="Coupon code"
              value={couponInput}
              onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => setCoupon(couponInput.trim())}
              disabled={!couponInput.trim()}
            >
              Apply
            </Button>
          </div>
          {q.coupon ? (
            <p
              role="status"
              className={cn('text-sm', q.coupon.ok ? 'text-success' : 'text-danger')}
            >
              {q.coupon.message}
              {!q.coupon.ok ? (
                <button
                  type="button"
                  className="ml-2 underline"
                  onClick={() => {
                    setCoupon('');
                    setCouponInput('');
                  }}
                >
                  Remove
                </button>
              ) : null}
            </p>
          ) : null}
          <TaxLines tax={q.tax} couponCode={q.coupon?.ok ? q.coupon.code : null} />
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <Button
            type="submit"
            className="w-full"
            disabled={busy || !chosen || Boolean(q.coupon && !q.coupon.ok)}
          >
            {busy
              ? 'Placing order…'
              : q.tax.totalPaise === 0
                ? 'Get it free'
                : 'Continue to payment'}
          </Button>
        </Panel>
      </div>
    </form>
  );
}

export default function CheckoutPage() {
  return (
    <>
      <PageHeader title="Checkout" description="Prices exclude GST; GST is added below." />
      <Suspense fallback={<LoadingList rows={3} />}>
        <Checkout />
      </Suspense>
    </>
  );
}
