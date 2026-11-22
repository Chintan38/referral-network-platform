'use client';

import type { BillingOverview, InvoiceView, SubscriptionView } from '@rnp/shared';
import { formatRupees } from '@rnp/shared';
import Link from 'next/link';
import { useState } from 'react';
import { OrderStatusBadge, PlanCard } from '@/components/billing/billing-bits';
import { DownloadButton } from '@/components/download-button';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'long' });

function CurrentPlan({ sub, onChange }: { sub: SubscriptionView; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const paid = sub.currentPeriodEnd !== null;
  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/v1/billing/me/${sub.cancelAtPeriodEnd ? 'resume' : 'cancel'}`);
      onChange();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">{sub.plan.name}</h2>
        {sub.status === 'TRIALING' ? <Badge tone="brand">Free trial</Badge> : null}
        {sub.source === 'ADMIN' ? <Badge>Given by the team</Badge> : null}
      </div>
      {paid ? (
        <p>
          {sub.cancelAtPeriodEnd || sub.status === 'TRIALING' ? 'Ends on ' : 'Paid until '}
          <strong>{longDate(sub.currentPeriodEnd!)}</strong>. After that you move to the free plan
          unless you buy again.
        </p>
      ) : (
        <p className="text-muted">The free plan has no end date.</p>
      )}
      {paid && sub.status === 'ACTIVE' && sub.source === 'PURCHASE' ? (
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm">
            <Link href={`/checkout?plan=${sub.plan.key}`}>Pay for the next period</Link>
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void toggle()}>
            {sub.cancelAtPeriodEnd ? 'Keep my plan' : 'Do not continue after this period'}
          </Button>
        </div>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </Panel>
  );
}

/** My plan, plans to choose from, orders and invoices. */
export default function BillingPage() {
  const billing = useApi(() => api.get<BillingOverview>('/v1/billing/me'), []);
  const invoices = useApi(() => api.get<{ items: InvoiceView[] }>('/v1/billing/me/invoices'), []);
  const [error, setError] = useState<string | null>(null);

  const trial = async (planKey: string) => {
    setError(null);
    try {
      await api.post('/v1/billing/me/trial', { planKey });
      await billing.reload();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  if (billing.error)
    return <ErrorState error={billing.error} onRetry={() => void billing.reload()} />;
  if (!billing.data) return <LoadingList rows={3} />;
  const b = billing.data;
  const open = b.orders.filter((o) => o.status === 'PENDING' || o.status === 'AWAITING_APPROVAL');

  return (
    <>
      <PageHeader
        title="Plan and billing"
        description="Your plan, payments and GST invoices. Prices exclude GST."
      />
      {error ? (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      ) : null}
      <div className="space-y-8">
        {b.current ? <CurrentPlan sub={b.current} onChange={() => void billing.reload()} /> : null}

        {open.length > 0 ? (
          <Alert tone="warning">
            {open.map((o) => (
              <p key={o.id}>
                Order {o.number} ({formatRupees(o.tax.totalPaise)}):{' '}
                {o.status === 'PENDING'
                  ? 'waiting for your payment. '
                  : 'we are checking your payment. '}
                <Link className="underline" href={`/billing/orders/${o.id}`}>
                  {o.status === 'PENDING' ? 'Pay now' : 'See the order'}
                </Link>
              </p>
            ))}
          </Alert>
        ) : null}

        <Panel className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Boost credits: {b.credits.boost}</h2>
            <p className="text-sm text-muted">
              One credit boosts an Ask for a week: it reaches more members and is listed first.
              {b.current && b.current.plan.limits.boostCredits > 0
                ? ` Your plan adds ${b.current.plan.limits.boostCredits} each period.`
                : ''}
            </p>
          </div>
          {b.boostPack ? (
            <Button asChild variant="outline">
              <Link href={`/checkout?item=CREDITS&key=${b.boostPack.key}`}>
                Buy {b.boostPack.credits} credits for {formatRupees(b.boostPack.pricePaise)} + GST
              </Link>
            </Button>
          ) : null}
        </Panel>

        <section aria-labelledby="plans-title" className="space-y-3">
          <h2 id="plans-title" className="text-lg font-semibold">
            Plans
          </h2>
          <div className="grid gap-4 md:grid-cols-3">
            {b.plans.map((p) => {
              const current = b.current?.plan.key === p.key;
              const canTrial =
                p.trialDays > 0 &&
                b.trialAvailable.includes(p.tier) &&
                b.current?.source === 'FREE';
              return (
                <PlanCard
                  key={p.id}
                  plan={p}
                  current={current}
                  action={
                    p.pricePaise > 0 ? (
                      <>
                        <Button asChild size="sm">
                          <Link href={`/checkout?plan=${p.key}`}>
                            {current ? 'Renew' : 'Choose'}
                          </Link>
                        </Button>
                        {canTrial ? (
                          <Button size="sm" variant="outline" onClick={() => void trial(p.key)}>
                            Try free for {p.trialDays} days
                          </Button>
                        ) : null}
                      </>
                    ) : null
                  }
                />
              );
            })}
          </div>
        </section>

        <section aria-labelledby="orders-title" className="space-y-3">
          <h2 id="orders-title" className="text-lg font-semibold">
            Orders
          </h2>
          {b.orders.length === 0 ? (
            <EmptyState title="No orders yet" />
          ) : (
            <ul className="space-y-2">
              {b.orders.map((o) => (
                <li key={o.id}>
                  <Link
                    href={`/billing/orders/${o.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-panel)] border border-line bg-surface p-3 hover:bg-accent"
                  >
                    <span>
                      <span className="font-medium">{o.number}</span> · {o.description}
                      <span className="block text-sm text-muted">
                        {formatRupees(o.tax.totalPaise)} · {longDate(o.createdAt)}
                      </span>
                    </span>
                    <OrderStatusBadge status={o.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="invoices-title" className="space-y-3">
          <h2 id="invoices-title" className="text-lg font-semibold">
            Invoices
          </h2>
          {!invoices.data ? (
            <LoadingList rows={1} />
          ) : invoices.data.items.length === 0 ? (
            <p className="text-muted">Invoices appear here once a payment is confirmed.</p>
          ) : (
            <ul className="space-y-2">
              {invoices.data.items.map((i) => (
                <li
                  key={i.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-panel)] border border-line bg-surface p-3"
                >
                  <span>
                    <span className="font-medium">{i.number}</span> · {i.description}
                    <span className="block text-sm text-muted">
                      {formatRupees(i.totalPaise)} · {longDate(i.issuedAt)}
                    </span>
                  </span>
                  <DownloadButton
                    path={`/v1/billing/me/invoices/${i.id}/pdf`}
                    label="PDF"
                    filename="invoice.pdf"
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
