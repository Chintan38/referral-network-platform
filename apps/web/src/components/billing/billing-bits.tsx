'use client';

import {
  ORDER_STATUS_LABELS,
  PLAN_FEATURES,
  PLAN_INTERVAL_LABELS,
  formatRupees,
  type OrderStatus,
  type PlanView,
  type TaxBreakdown,
} from '@rnp/shared';
import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const ORDER_TONE: Record<OrderStatus, 'neutral' | 'warning' | 'brand' | 'success' | 'danger'> = {
  PENDING: 'warning',
  AWAITING_APPROVAL: 'brand',
  PAID: 'success',
  CANCELLED: 'neutral',
  REFUNDED: 'neutral',
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <Badge tone={ORDER_TONE[status]}>{ORDER_STATUS_LABELS[status]}</Badge>;
}

export function planPrice(plan: Pick<PlanView, 'pricePaise' | 'interval'>): string {
  return plan.pricePaise === 0 ? 'Free' : formatRupees(plan.pricePaise);
}

/** What a plan includes, in words. */
export function planBenefits(plan: PlanView): string[] {
  const features = PLAN_FEATURES.filter((f) => plan.features.includes(f.key)).map((f) => f.label);
  const l = plan.limits;
  return [
    l.asksPerMonth === null ? 'Unlimited Asks' : `Up to ${l.asksPerMonth} Asks a month`,
    `${l.myThemes} saved card ${l.myThemes === 1 ? 'theme' : 'themes'}`,
    ...(l.boostCredits > 0
      ? [`${l.boostCredits} boost credits ${plan.interval === 'YEAR' ? 'a year' : 'a month'}`]
      : []),
    ...features,
  ];
}

export function PlanCard({
  plan,
  current,
  action,
}: {
  plan: PlanView;
  current?: boolean;
  action?: ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex flex-col rounded-[var(--radius-panel)] border bg-surface p-5',
        current ? 'border-brand ring-2 ring-brand/30' : 'border-line',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">{plan.name}</h3>
        {current ? <Badge tone="brand">Your plan</Badge> : null}
      </div>
      <p className="mt-2">
        <span className="text-3xl font-semibold tabular-nums">{planPrice(plan)}</span>{' '}
        <span className="text-sm text-muted">
          {PLAN_INTERVAL_LABELS[plan.interval]}
          {plan.pricePaise > 0 ? ' + GST' : ''}
        </span>
      </p>
      {plan.description ? <p className="mt-2 text-sm text-muted">{plan.description}</p> : null}
      <ul className="mt-4 flex-1 space-y-1.5 text-sm">
        {planBenefits(plan).map((b) => (
          <li key={b} className="flex gap-2">
            <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
            {b}
          </li>
        ))}
      </ul>
      {plan.trialDays > 0 ? (
        <p className="mt-3 text-xs text-muted">{plan.trialDays}-day free trial available</p>
      ) : null}
      {action ? <div className="mt-4 flex flex-wrap gap-2">{action}</div> : null}
    </div>
  );
}

/** Price, discount, GST and total, as on the invoice. */
export function TaxLines({ tax, couponCode }: { tax: TaxBreakdown; couponCode?: string | null }) {
  const rows: Array<[string, number, boolean?]> = [['Price', tax.subtotalPaise]];
  if (tax.discountPaise > 0)
    rows.push([`Discount${couponCode ? ` (${couponCode})` : ''}`, -tax.discountPaise]);
  if (tax.intraState) {
    rows.push(
      [`CGST ${tax.gstRate / 2}%`, tax.cgstPaise],
      [`SGST ${tax.gstRate / 2}%`, tax.sgstPaise],
    );
  } else {
    rows.push([`IGST ${tax.gstRate}%`, tax.igstPaise]);
  }
  rows.push(['Total', tax.totalPaise, true]);
  return (
    <dl className="space-y-1 text-sm">
      {rows.map(([label, value, total]) => (
        <div
          key={label}
          className={cn(
            'flex justify-between gap-4',
            total && 'border-t border-line pt-2 text-base font-semibold',
          )}
        >
          <dt>{label}</dt>
          <dd className="tabular-nums">
            {value < 0 ? `− ${formatRupees(-value)}` : formatRupees(value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}
