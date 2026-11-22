'use client';

import { formatRupees, type AdsReport, type RevenueReport } from '@rnp/shared';
import { useState, type ReactNode } from 'react';
import {
  BarList,
  ChartCard,
  ColumnChart,
  Donut,
  EmptyChart,
  SERIES,
  percent,
} from '@/components/analytics/charts';
import { DownloadButton } from '@/components/download-button';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { ErrorState, LoadingList } from '@/components/states';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api-client';
import { useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

function today(): string {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

/** Indian financial year start (1 April) for a date. */
function fyStart(day: string): string {
  const [y, m] = day.split('-').map(Number) as [number, number];
  return `${m >= 4 ? y : y - 1}-04-01`;
}

const PRESETS = [
  { label: 'This financial year', range: () => ({ from: fyStart(today()), to: today() }) },
  { label: 'This month', range: () => ({ from: `${today().slice(0, 7)}-01`, to: today() }) },
  {
    label: 'Last 12 months',
    range: () => {
      const t = today();
      const d = new Date(`${t}T00:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() - 11, 1);
      return { from: d.toISOString().slice(0, 10), to: t };
    },
  },
];

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div
      className="rounded-[var(--radius-panel)] border border-line bg-surface p-3"
      data-print-avoid-break
    >
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
      {hint ? <dd className="text-xs text-muted">{hint}</dd> : null}
    </div>
  );
}

const rupeesShort = (paise: number) => formatRupees(paise).replace(/\.00$/, '');
const monthLabel = (m: string) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  });

/** Ads section; hidden when the ads module is off or the viewer cannot manage ads. */
function AdsRevenue({ range }: { range: { from: string; to: string } }) {
  const ads = useApi(
    () => api.get<AdsReport>('/v1/admin/ads/report', range),
    [range.from, range.to],
  );
  if (!ads.data) return null;
  const t = ads.data.totals;
  return (
    <section aria-labelledby="ads-revenue" className="space-y-3">
      <h2 id="ads-revenue" className="font-semibold">
        Ads
      </h2>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Ad revenue"
          value={formatRupees(t.revenuePaise)}
          hint="before GST, billed outside checkout"
        />
        <Stat label="Impressions" value={t.impressions.toLocaleString('en-IN')} />
        <Stat label="Clicks" value={t.clicks.toLocaleString('en-IN')} />
        <Stat label="Click-through rate" value={percent(t.ctr, 2)} />
      </dl>
    </section>
  );
}

function Revenue() {
  const [range, setRange] = useState(PRESETS[0]!.range());
  const [preset, setPreset] = useState(0);
  const report = useApi(
    () => api.get<RevenueReport>('/v1/admin/payments/revenue', range),
    [range.from, range.to],
  );
  const r = report.data;
  const monthly = (r?.monthly ?? []).map((m) => ({
    month: m.month,
    revenue: Math.round(m.taxablePaise / 100),
    gst: Math.round(m.gstPaise / 100),
    refunds: Math.round(m.refundedPaise / 100),
  }));
  const series = [
    { key: 'revenue', label: 'Revenue before GST (₹)', color: SERIES[0] },
    { key: 'gst', label: 'GST collected (₹)', color: SERIES[1] },
    { key: 'refunds', label: 'Refunds (₹)', color: SERIES[2] },
  ];

  return (
    <>
      <PageHeader
        title="Revenue"
        description="Paid orders by when they were paid; amounts before GST unless marked. Plans, boost credits and physical card orders."
        actions={
          <DownloadButton
            path="/v1/admin/payments/revenue/export"
            query={range}
            label="Export CSV"
            filename="revenue.csv"
          />
        }
      />
      <div
        className="mb-6 flex flex-wrap items-end gap-3 rounded-[var(--radius-panel)] border border-line bg-surface p-3"
        data-print-hide
      >
        <div role="group" aria-label="Period" className="flex flex-wrap gap-1">
          {PRESETS.map((p, i) => (
            <button
              key={p.label}
              type="button"
              aria-pressed={preset === i}
              onClick={() => {
                setPreset(i);
                setRange(p.range());
              }}
              className={cn(
                'h-9 rounded-full border px-3 text-sm font-medium',
                preset === i ? 'border-brand bg-brand text-white' : 'border-line bg-surface',
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-sm">
          From
          <Input
            type="date"
            className="h-9 w-40"
            value={range.from}
            max={range.to}
            onChange={(e) => {
              if (e.target.value) {
                setPreset(-1);
                setRange({ ...range, from: e.target.value });
              }
            }}
          />
        </label>
        <label className="flex items-center gap-1.5 text-sm">
          To
          <Input
            type="date"
            className="h-9 w-40"
            value={range.to}
            min={range.from}
            onChange={(e) => {
              if (e.target.value) {
                setPreset(-1);
                setRange({ ...range, to: e.target.value });
              }
            }}
          />
        </label>
      </div>
      {report.error ? (
        <ErrorState error={report.error} onRetry={() => void report.reload()} />
      ) : !r ? (
        <LoadingList rows={3} />
      ) : (
        <div className="space-y-8">
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Stat
              label="Revenue before GST"
              value={rupeesShort(r.totals.taxablePaise)}
              hint={`${r.totals.orders} paid orders`}
            />
            <Stat label="GST collected" value={rupeesShort(r.totals.gstPaise)} />
            <Stat label="Received (with GST)" value={rupeesShort(r.totals.grossPaise)} />
            <Stat label="Refunds" value={rupeesShort(r.totals.refundedPaise)} />
            <Stat
              label="Net revenue"
              value={rupeesShort(r.totals.netPaise)}
              hint="before GST, after refunds"
            />
            <Stat label="Coupon discounts" value={rupeesShort(r.totals.discountPaise)} />
          </dl>

          <ChartCard
            title="Revenue per month"
            legend={series}
            table={{
              columns: ['Month', 'Revenue (₹)', 'GST (₹)', 'Refunds (₹)'],
              rows: monthly.map((m) => [monthLabel(m.month), m.revenue, m.gst, m.refunds]),
            }}
          >
            {monthly.every((m) => m.revenue + m.gst + m.refunds === 0) ? (
              <EmptyChart />
            ) : (
              <ColumnChart data={monthly} xKey="month" series={series} xFormat={monthLabel} />
            )}
          </ChartCard>

          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard
              title="Revenue by what was sold"
              table={{
                columns: ['Item', 'Orders', 'Revenue (₹)'],
                rows: r.byItem.map((i) => [i.label, i.orders, Math.round(i.taxablePaise / 100)]),
              }}
            >
              <Donut
                data={Object.fromEntries(
                  r.byItem.map((i) => [i.label, Math.round(i.taxablePaise / 100)]),
                )}
              />
            </ChartCard>
            <ChartCard
              title="By payment method"
              table={{
                columns: ['Method', 'Orders', 'Received (₹)'],
                rows: r.byProvider.map((p) => [
                  p.provider,
                  p.orders,
                  Math.round(p.grossPaise / 100),
                ]),
              }}
            >
              <BarList
                items={r.byProvider.map((p) => ({
                  label: p.provider,
                  value: p.grossPaise,
                  hint: `(${p.orders} orders)`,
                }))}
                format={rupeesShort}
              />
            </ChartCard>
          </div>

          <section aria-labelledby="subs-title" className="space-y-3">
            <h2 id="subs-title" className="text-lg font-semibold">
              Subscriptions
            </h2>
            <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              <Stat label="Paid plans active now" value={r.subscriptions.activePaid} />
              <Stat label="Free trials now" value={r.subscriptions.trialing} />
              <Stat
                label="Monthly recurring revenue"
                value={rupeesShort(r.subscriptions.mrrPaise)}
                hint="before GST; yearly plans ÷ 12"
              />
              <Stat
                label="New paid plans"
                value={r.subscriptions.newInRange}
                hint="in the period"
              />
              <Stat
                label="Ended without renewal"
                value={r.subscriptions.churnedInRange}
                hint="in the period"
              />
              <Stat
                label="Churn rate"
                value={percent(r.subscriptions.churnRate, 1)}
                hint="of paid plans active at the start"
              />
            </dl>
            <ChartCard title="Active paid plans by plan">
              <BarList
                items={r.subscriptions.byPlan.map((p) => ({ label: p.name, value: p.active }))}
              />
            </ChartCard>
          </section>
          <AdsRevenue range={range} />
        </div>
      )}
    </>
  );
}

export default function SuperAdminRevenuePage() {
  return (
    <RequirePermission permission="payments.manage">
      <Revenue />
    </RequirePermission>
  );
}
