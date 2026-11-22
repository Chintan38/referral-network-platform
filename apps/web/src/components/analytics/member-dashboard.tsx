'use client';

import {
  ANALYTICS_PRESETS,
  CONTACT_ACTION_LABELS,
  CONTACT_ACTIONS,
  GOAL_LABELS,
  GOAL_METRICS,
  LEVEL_LABELS,
  POINT_RULE_LABELS,
  addDays,
  istDate,
  type AnalyticsPreferencesView,
  type AppointmentView,
  type CardLeadView,
  type GoalMetric,
  type Kpi,
  type MemberDashboard as Dashboard,
  type MyPoints,
  type TestimonialView,
} from '@rnp/shared';
import { ArrowDownRight, ArrowUpRight, Download, Printer, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  BarList,
  ChartCard,
  ColumnChart,
  Donut,
  EmptyChart,
  Progress,
  SERIES,
  TrendChart,
  formatNumber,
  percent,
  shortDate,
} from './charts';
import { DownloadButton } from '@/components/download-button';
import { ErrorState } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { ApiRequestError, api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

const REFRESH_MS = 60_000;
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SOURCE_LABELS: Record<string, string> = {
  link: 'Link',
  qr: 'QR code',
  nfc: 'NFC tap',
  whatsapp: 'WhatsApp share',
  search: 'Search',
  other: 'Other',
};
const DEVICE_LABELS: Record<string, string> = {
  mobile: 'Mobile',
  desktop: 'Desktop',
  tablet: 'Tablet',
};

/** Lists that only exist once the member has a card come back as 404 before that. */
async function optional<T>(load: () => Promise<T>, empty: T): Promise<T> {
  try {
    return await load();
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 404) return empty;
    throw err;
  }
}

function rupees(value: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value);
}

function duration(seconds: number | null): string {
  if (seconds === null) return '—';
  if (seconds < 90) return `${seconds} s`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`;
  if (seconds < 172_800) return `${Math.round(seconds / 3600)} h`;
  return `${Math.round(seconds / 86_400)} days`;
}

function monthLabel(month: string): string {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', {
    month: 'short',
    timeZone: 'UTC',
  });
}

function csvDownload(name: string, rows: Array<Array<string | number | null>>) {
  const escape = (v: string | number | null) => {
    const s = v === null ? '' : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const blob = new Blob([rows.map((r) => r.map(escape).join(',')).join('\r\n') + '\r\n'], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function Section({ title, children, id }: { title: string; children: ReactNode; id: string }) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div
      className="rounded-[var(--radius-panel)] border border-line bg-surface p-3"
      data-print-avoid-break
    >
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums">{value}</dd>
      {hint ? <dd className="text-xs text-muted">{hint}</dd> : null}
    </div>
  );
}

/** KPI tile: value and change against the previous period, with an arrow and words (not colour alone). */
function KpiTile({ kpi }: { kpi: Kpi }) {
  const up = (kpi.change ?? 0) > 0;
  const down = (kpi.change ?? 0) < 0;
  return (
    <div
      className="rounded-[var(--radius-panel)] border border-line bg-surface p-4"
      data-print-avoid-break
    >
      <dt className="text-sm text-muted">{kpi.label}</dt>
      <dd className="mt-1 text-3xl font-semibold tabular-nums">{formatNumber(kpi.value)}</dd>
      {kpi.previous !== null ? (
        <dd className="mt-1 flex items-center gap-1 text-sm">
          {kpi.change === null ? (
            <span className="text-muted">{kpi.previous === 0 ? 'none before' : 'no change'}</span>
          ) : (
            <span
              className={cn(
                'flex items-center gap-0.5 font-medium',
                up && 'text-success',
                down && 'text-danger',
              )}
            >
              {up ? (
                <ArrowUpRight className="size-4" aria-hidden="true" />
              ) : down ? (
                <ArrowDownRight className="size-4" aria-hidden="true" />
              ) : null}
              {up ? '+' : ''}
              {percent(kpi.change)}
              <span className="sr-only">{up ? ' up' : down ? ' down' : ''}</span>
            </span>
          )}
          <span className="text-muted">vs {formatNumber(kpi.previous)} before</span>
        </dd>
      ) : null}
    </div>
  );
}

function Controls({
  range,
  setRange,
  compare,
  setCompare,
  onRefresh,
  generatedAt,
  loading,
}: {
  range: { from: string; to: string };
  setRange: (r: { from: string; to: string }) => void;
  compare: boolean;
  setCompare: (v: boolean) => void;
  onRefresh: () => void;
  generatedAt: string | null;
  loading: boolean;
}) {
  const today = istDate();
  const preset = ANALYTICS_PRESETS.find(
    (d) => range.to === today && range.from === addDays(today, -(d - 1)),
  );
  return (
    <div
      className="flex flex-wrap items-end gap-3 rounded-[var(--radius-panel)] border border-line bg-surface p-3"
      data-print-hide
    >
      <div role="group" aria-label="Date range" className="flex flex-wrap gap-1">
        {ANALYTICS_PRESETS.map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={preset === d}
            onClick={() => setRange({ from: addDays(today, -(d - 1)), to: today })}
            className={cn(
              'h-9 rounded-full border px-3 text-sm font-medium',
              preset === d ? 'border-brand bg-brand text-white' : 'border-line bg-surface',
            )}
          >
            {d} days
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
          onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })}
        />
      </label>
      <label className="flex items-center gap-1.5 text-sm">
        To
        <Input
          type="date"
          className="h-9 w-40"
          value={range.to}
          min={range.from}
          max={today}
          onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })}
        />
      </label>
      <label className="flex h-9 items-center gap-2 text-sm">
        <Switch
          checked={compare}
          onCheckedChange={setCompare}
          aria-label="Compare with the previous period"
        />
        Compare with previous period
      </label>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted" aria-live="polite">
          {loading
            ? 'Updating…'
            : generatedAt
              ? `Updated ${new Date(generatedAt).toLocaleTimeString('en-IN')}`
              : ''}
        </span>
        <Button size="sm" variant="ghost" onClick={onRefresh} aria-label="Refresh now">
          <RefreshCw aria-hidden="true" />
        </Button>
        <DownloadButton
          path="/v1/analytics/me/export"
          query={{ from: range.from, to: range.to }}
          label="CSV"
          filename="dashboard.csv"
        />
        <Button size="sm" variant="outline" onClick={() => window.print()}>
          <Printer aria-hidden="true" /> PDF
        </Button>
      </div>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <span className="sr-only">Loading your numbers…</span>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <div
            key={i}
            className="h-24 animate-pulse rounded-[var(--radius-panel)] border border-line bg-surface"
          />
        ))}
      </div>
      <div className="h-72 animate-pulse rounded-[var(--radius-panel)] border border-line bg-surface" />
    </div>
  );
}

function CardPerformance({ d, compare }: { d: Dashboard; compare: boolean }) {
  const c = d.card;
  const trendSeries = [
    { key: 'views' as const, label: 'Views', color: SERIES[0] },
    { key: 'uniqueVisitors' as const, label: 'Unique visitors', color: SERIES[1] },
    ...(compare
      ? [
          {
            key: 'previousViews' as const,
            label: 'Views, previous period',
            color: 'var(--series-muted)',
            dashed: true,
          },
        ]
      : []),
  ];
  const noViews = c.funnel.views === 0;
  return (
    <Section title="Card performance" id="dash-card">
      <ChartCard
        title="Views over time"
        legend={trendSeries}
        table={{
          columns: ['Date', 'Views', 'Unique visitors', ...(compare ? ['Previous period'] : [])],
          rows: c.daily.map((r) => [
            shortDate(r.date),
            r.views,
            r.uniqueVisitors,
            ...(compare ? [r.previousViews ?? 0] : []),
          ]),
        }}
      >
        {noViews ? (
          <EmptyChart text="No card views in this period. Share your card link to start." />
        ) : (
          <TrendChart data={c.daily} xKey="date" series={trendSeries} />
        )}
      </ChartCard>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Contact actions"
          description="Taps on the buttons of your card"
          table={{
            columns: ['Action', 'Taps'],
            rows: CONTACT_ACTIONS.map((a) => [CONTACT_ACTION_LABELS[a], c.actions[a]]),
          }}
        >
          <BarList
            items={CONTACT_ACTIONS.map((a) => ({
              label: CONTACT_ACTION_LABELS[a],
              value: c.actions[a],
            }))}
          />
          <p className="mt-3 text-xs text-muted">
            Also: {formatNumber(c.otherTaps.website)} website, {formatNumber(c.otherTaps.social)}{' '}
            social link and {formatNumber(c.otherTaps.share)} share taps.
          </p>
        </ChartCard>
        <ChartCard
          title="From views to business"
          description="Of the people who opened your card"
          table={{
            columns: ['Step', 'Count'],
            rows: [
              ['Views', c.funnel.views],
              ['Contact actions', c.funnel.contactActions],
              ['Inquiries', c.funnel.inquiries],
              ['Appointments', c.funnel.appointments],
            ],
          }}
        >
          <BarList
            items={[
              { label: 'Views', value: c.funnel.views },
              {
                label: 'Contact actions',
                value: c.funnel.contactActions,
                hint: c.funnel.views
                  ? `(${percent(c.funnel.contactActions / c.funnel.views)})`
                  : undefined,
              },
              { label: 'Inquiries', value: c.funnel.inquiries },
              { label: 'Appointments', value: c.funnel.appointments },
            ]}
            color="var(--seq-3)"
          />
        </ChartCard>
        <ChartCard
          title="Where visitors came from"
          table={{
            columns: ['Source', 'Views'],
            rows: Object.entries(c.sources).map(([k, v]) => [SOURCE_LABELS[k] ?? k, v]),
          }}
        >
          <Donut data={c.sources} labels={SOURCE_LABELS} />
        </ChartCard>
        <ChartCard
          title="Devices and cities"
          table={{
            columns: ['Device or city', 'Views'],
            rows: [
              ...Object.entries(c.devices).map(
                ([k, v]) => [DEVICE_LABELS[k] ?? k, v] as [string, number],
              ),
              ...c.topCities.map((x) => [x.city, x.views] as [string, number]),
            ],
          }}
        >
          <Donut data={c.devices} labels={DEVICE_LABELS} height={140} />
          <h4 className="mb-2 mt-4 text-sm font-medium">Top cities</h4>
          {c.topCities.length > 0 ? (
            <BarList items={c.topCities.map((x) => ({ label: x.city, value: x.views }))} />
          ) : (
            <p className="text-sm text-muted">
              Cities appear when the server&apos;s proxy reports them.
            </p>
          )}
        </ChartCard>
      </div>
    </Section>
  );
}

function Communication({ d }: { d: Dashboard }) {
  const leads = useApi(
    () => optional(() => api.get<{ items: CardLeadView[] }>('/v1/cards/me/leads'), { items: [] }),
    [],
  );
  const appointments = useApi(
    () =>
      optional(() => api.get<{ items: AppointmentView[] }>('/v1/cards/me/appointments'), {
        items: [],
      }),
    [],
  );
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const filtered = (leads.data?.items ?? []).filter(
    (l) =>
      (!status || l.status === status) &&
      (!search ||
        `${l.name} ${l.email ?? ''} ${l.phone ?? ''} ${l.message ?? ''}`
          .toLowerCase()
          .includes(search.toLowerCase())),
  );
  const c = d.communication;
  const upcoming = (appointments.data?.items ?? [])
    .filter(
      (a) => a.status !== 'CANCELLED' && a.status !== 'DECLINED' && new Date(a.endsAt) > new Date(),
    )
    .slice(0, 5);
  return (
    <Section title="Inquiries and communication" id="dash-comm">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Calls" value={formatNumber(c.calls)} />
        <Stat label="WhatsApp taps" value={formatNumber(c.whatsapp)} />
        <Stat label="Inquiries" value={formatNumber(c.inquiries)} />
        <Stat label="Chat messages sent" value={formatNumber(c.messagesSent)} />
        <Stat label="Chat messages received" value={formatNumber(c.messagesReceived)} />
        <Stat
          label="Average reply time"
          value={duration(c.averageResponseSeconds)}
          hint="in introduction chats"
        />
      </dl>
      <div className="grid gap-4 lg:grid-cols-3">
        <ChartCard
          className="lg:col-span-2"
          title="Inquiries from your card"
          description="All time, newest first"
          action={
            filtered.length > 0 ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  csvDownload('inquiries.csv', [
                    ['Date', 'Name', 'Email', 'Phone', 'Status', 'Message'],
                    ...filtered.map((l) => [
                      l.createdAt.slice(0, 10),
                      l.name,
                      l.email,
                      l.phone,
                      l.status,
                      l.message,
                    ]),
                  ])
                }
              >
                <Download aria-hidden="true" /> CSV
              </Button>
            ) : null
          }
        >
          <div className="mb-3 flex flex-wrap gap-2" data-print-hide>
            <Input
              aria-label="Search inquiries"
              placeholder="Search name, email, phone or message"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 max-w-xs"
            />
            <Select
              aria-label="Filter by status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="h-9 w-40"
            >
              <option value="">All statuses</option>
              <option value="NEW">New</option>
              <option value="CONTACTED">Contacted</option>
              <option value="CLOSED">Closed</option>
            </Select>
          </div>
          {leads.error ? (
            <ErrorState error={leads.error} onRetry={() => void leads.reload()} />
          ) : filtered.length === 0 ? (
            <EmptyChart
              text={leads.data?.items.length ? 'No inquiries match.' : 'No inquiries yet.'}
            />
          ) : (
            <div className="max-h-80 overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-surface text-muted">
                  <tr>
                    <th className="py-1 pr-3 font-medium">Date</th>
                    <th className="py-1 pr-3 font-medium">From</th>
                    <th className="py-1 pr-3 font-medium">Status</th>
                    <th className="py-1 font-medium">Message</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((l) => (
                    <tr key={l.id} className="border-t border-line align-top">
                      <td className="py-1.5 pr-3 whitespace-nowrap">
                        {shortDate(l.createdAt.slice(0, 10))}
                      </td>
                      <td className="py-1.5 pr-3">
                        {l.name}
                        <span className="block text-xs text-muted">{l.phone ?? l.email}</span>
                      </td>
                      <td className="py-1.5 pr-3">
                        <Badge
                          tone={
                            l.status === 'NEW'
                              ? 'brand'
                              : l.status === 'CLOSED'
                                ? 'success'
                                : 'neutral'
                          }
                        >
                          {l.status.toLowerCase()}
                        </Badge>
                      </td>
                      <td className="py-1.5 text-muted">
                        {l.message ? l.message.slice(0, 120) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-2 text-sm">
            <Link className="underline" href="/card/inbox">
              Answer inquiries and bookings
            </Link>
          </p>
        </ChartCard>
        <ChartCard
          title="Upcoming appointments"
          description={`${formatNumber(c.appointments)} booked in this period`}
        >
          {upcoming.length === 0 ? (
            <EmptyChart text="No upcoming appointments." />
          ) : (
            <ul className="space-y-2 text-sm">
              {upcoming.map((a) => (
                <li key={a.id} className="flex justify-between gap-2">
                  <span>{a.name}</span>
                  <span className="text-muted">
                    {new Date(a.startsAt).toLocaleString('en-IN', {
                      timeZone: 'Asia/Kolkata',
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </ChartCard>
      </div>
    </Section>
  );
}

function Referrals({ d }: { d: Dashboard }) {
  const r = d.referrals;
  const series = [
    { key: 'given' as const, label: 'Given', color: SERIES[0] },
    { key: 'received' as const, label: 'Received', color: SERIES[1] },
  ];
  return (
    <Section title="Referrals" id="dash-ref">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Referrals given" value={formatNumber(r.given)} />
        <Stat label="Referrals received" value={formatNumber(r.received)} />
        <Stat
          label="Business closed"
          value={formatNumber(r.businessClosed)}
          hint={rupees(r.businessValue)}
        />
        <Stat
          label="Success rate"
          value={percent(r.successRate)}
          hint="of completed introductions"
        />
      </dl>
      <div className="grid gap-4 lg:grid-cols-3">
        <ChartCard
          className="lg:col-span-2"
          title="Given and received per month"
          description="The 12 months up to the end of the period"
          legend={series}
          table={{
            columns: ['Month', 'Given', 'Received'],
            rows: r.monthly.map((m) => [m.month, m.given, m.received]),
          }}
        >
          {r.monthly.every((m) => m.given + m.received === 0) ? (
            <EmptyChart />
          ) : (
            <ColumnChart data={r.monthly} xKey="month" series={series} xFormat={monthLabel} />
          )}
        </ChartCard>
        <div className="space-y-4">
          <ChartCard title="Introductions">
            <BarList
              color="var(--seq-3)"
              items={[
                { label: 'Matched', value: r.funnel.matched },
                { label: 'Accepted', value: r.funnel.accepted },
                { label: 'Business closed', value: r.funnel.closed },
              ]}
            />
          </ChartCard>
          <ChartCard
            title="Top partners"
            description="Members you were introduced to (both agreed)"
          >
            {r.topPartners.length === 0 ? (
              <EmptyChart text="No introductions in this period." />
            ) : (
              <ul className="space-y-1 text-sm">
                {r.topPartners.map((p) => (
                  <li key={p.userId} className="flex justify-between">
                    <Link
                      className="underline-offset-2 hover:underline"
                      href={`/people/${p.userId}`}
                    >
                      {p.name}
                    </Link>
                    <span className="tabular-nums text-muted">{p.introductions}</span>
                  </li>
                ))}
              </ul>
            )}
          </ChartCard>
        </div>
      </div>
    </Section>
  );
}

function Testimonials() {
  const received = useApi(
    () => api.get<{ items: TestimonialView[] }>('/v1/testimonials/received'),
    [],
  );
  const items = received.data?.items ?? [];
  const approved = items.filter((t) => t.status === 'APPROVED');
  const pending = items.filter((t) => t.status === 'PENDING');
  const average = approved.length
    ? approved.reduce((a, t) => a + t.rating, 0) / approved.length
    : null;
  const distribution = [5, 4, 3, 2, 1].map((stars) => ({
    label: `${stars} ${stars === 1 ? 'star' : 'stars'}`,
    value: approved.filter((t) => t.rating === stars).length,
  }));
  return (
    <Section title="Testimonials" id="dash-testimonials">
      {received.error ? (
        <ErrorState error={received.error} onRetry={() => void received.reload()} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <dl className="grid grid-cols-3 gap-3 lg:col-span-3">
            <Stat label="Testimonials" value={formatNumber(approved.length)} />
            <Stat
              label="Average rating"
              value={average === null ? '—' : `${average.toFixed(1)} / 5`}
            />
            <Stat
              label="Waiting for you"
              value={formatNumber(pending.length)}
              hint={
                pending.length ? (
                  <Link className="underline" href="/testimonials">
                    Approve or reject
                  </Link>
                ) : undefined
              }
            />
          </dl>
          <ChartCard
            title="Ratings"
            table={{
              columns: ['Rating', 'Testimonials'],
              rows: distribution.map((x) => [x.label, x.value]),
            }}
          >
            <BarList items={distribution} color="var(--series-4)" />
          </ChartCard>
          <ChartCard className="lg:col-span-2" title="Recent testimonials">
            {approved.length === 0 ? (
              <EmptyChart text="No approved testimonials yet." />
            ) : (
              <ul className="space-y-3 text-sm">
                {approved.slice(0, 3).map((t) => (
                  <li key={t.id}>
                    <p>
                      <span aria-label={`${t.rating} out of 5`}>{'★'.repeat(t.rating)}</span> —{' '}
                      {t.author.name}
                    </p>
                    <p className="text-muted">{t.text}</p>
                  </li>
                ))}
              </ul>
            )}
          </ChartCard>
        </div>
      )}
    </Section>
  );
}

function Points({ d }: { d: Dashboard }) {
  const mine = useApi(() => api.get<MyPoints>('/v1/points/me'), []);
  const p = mine.data;
  const byActivity = Object.fromEntries(
    Object.entries(d.points.byActivity).map(([rule, v]) => [rule, v]),
  );
  const ruleLabels = POINT_RULE_LABELS as Record<string, string>;
  return (
    <Section title="Points" id="dash-points">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat
          label="Total points"
          value={p ? formatNumber(p.points) : '…'}
          hint={p ? `${LEVEL_LABELS[p.level]} level` : undefined}
        />
        <Stat label="This month" value={p ? formatNumber(p.monthlyPoints) : '…'} />
        <Stat label="Earned in this period" value={formatNumber(d.points.earned)} />
        <Stat
          label="Rank in your city"
          value={p?.rankInCity ? `#${p.rankInCity}` : '—'}
          hint="Leaderboard"
        />
      </dl>
      {p?.nextLevel ? (
        <div className="rounded-[var(--radius-panel)] border border-line bg-surface p-4">
          <Progress
            value={p.points}
            max={p.nextLevel.points}
            label={`Progress to ${LEVEL_LABELS[p.nextLevel.level]}`}
          />
        </div>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-3">
        <ChartCard
          className="lg:col-span-2"
          title="Points earned per day"
          table={{
            columns: ['Date', 'Points'],
            rows: d.points.daily.map((x) => [shortDate(x.date), x.points]),
          }}
        >
          {d.points.earned === 0 ? (
            <EmptyChart />
          ) : (
            <TrendChart
              data={d.points.daily}
              xKey="date"
              series={[{ key: 'points', label: 'Points', color: SERIES[0] }]}
              height={200}
            />
          )}
        </ChartCard>
        <ChartCard
          title="Points by activity"
          table={{
            columns: ['Activity', 'Points'],
            rows: Object.entries(byActivity).map(([k, v]) => [ruleLabels[k] ?? k, v]),
          }}
        >
          <Donut data={byActivity} labels={ruleLabels} height={140} />
        </ChartCard>
      </div>
      {p ? (
        <details className="rounded-[var(--radius-panel)] border border-line bg-surface p-4">
          <summary className="cursor-pointer font-medium">How to earn more points</summary>
          <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
            {p.rules
              .filter((r) => r.points > 0)
              .map((r) => (
                <li key={r.rule} className="flex justify-between gap-2">
                  <span>{ruleLabels[r.rule] ?? r.rule}</span>
                  <span className="tabular-nums text-muted">+{r.points}</span>
                </li>
              ))}
          </ul>
        </details>
      ) : null}
    </Section>
  );
}

function Network({ d }: { d: Dashboard }) {
  const n = d.network;
  return (
    <Section title="Network" id="dash-network">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Gives added" value={formatNumber(n.connectionsAdded)} />
        <Stat label="Asks posted" value={formatNumber(n.asksPosted)} />
        <Stat label="Match rate" value={percent(n.matchRate)} hint="asks that reached someone" />
        <Stat label="Requests received" value={formatNumber(n.matchesReceived)} />
      </dl>
      <div className="rounded-[var(--radius-panel)] border border-line bg-surface p-4">
        <Progress value={n.profileCompleteness.percent} max={100} label="Profile complete (%)" />
        {n.profileCompleteness.missing.length > 0 ? (
          <p className="mt-2 text-sm text-muted">
            Missing: {n.profileCompleteness.missing.join(', ')}.{' '}
            <Link className="underline" href="/settings/profile">
              Complete your profile
            </Link>
          </p>
        ) : null}
      </div>
    </Section>
  );
}

function Insights({
  d,
  preferences,
  onSaved,
}: {
  d: Dashboard;
  preferences: AnalyticsPreferencesView | null;
  onSaved: () => void;
}) {
  const i = d.insights;
  const [goals, setGoals] = useState(preferences?.goals ?? []);
  const [weekly, setWeekly] = useState(preferences?.weeklyReport ?? false);
  const [metric, setMetric] = useState<GoalMetric>('card_view');
  const [target, setTarget] = useState(50);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  async function save(next: { weeklyReport: boolean; goals: typeof goals }) {
    setMessage(null);
    try {
      const saved = await api.put<AnalyticsPreferencesView>('/v1/analytics/me/preferences', next);
      setGoals(saved.goals);
      setWeekly(saved.weeklyReport);
      setMessage({ tone: 'success', text: 'Saved.' });
      onSaved();
    } catch (err) {
      setMessage({ tone: 'danger', text: errorMessage(err) });
    }
  }

  return (
    <Section title="Insights and goals" id="dash-insights">
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Suggestions">
          {i.bestDay !== null && i.bestHour !== null ? (
            <p className="mb-3 text-sm">
              Best time to share your card:{' '}
              <strong>
                {DAY_NAMES[i.bestDay]}s around {i.bestHour % 12 || 12}{' '}
                {i.bestHour < 12 ? 'am' : 'pm'}
              </strong>{' '}
              (from your card views, last 90 days).
            </p>
          ) : null}
          {i.suggestions.length === 0 ? (
            <p className="text-sm text-muted">
              You are doing everything we would suggest. Keep it up.
            </p>
          ) : (
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {i.suggestions.map((s) => (
                <li key={s.text}>
                  <Link className="underline-offset-2 hover:underline" href={s.href}>
                    {s.text}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </ChartCard>
        <ChartCard title="Monthly goals" description="Progress this calendar month">
          <div className="space-y-3">
            {i.goals.length === 0 ? (
              <p className="text-sm text-muted">Set a goal, for example 50 card views a month.</p>
            ) : null}
            {i.goals.map((g) => (
              <div key={g.metric} className="flex items-end gap-2">
                <div className="flex-1">
                  <Progress value={g.current} max={g.target} label={g.label} />
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  data-print-hide
                  aria-label={`Remove the ${g.label} goal`}
                  onClick={() =>
                    void save({
                      weeklyReport: weekly,
                      goals: goals.filter((x) => x.metric !== g.metric),
                    })
                  }
                >
                  Remove
                </Button>
              </div>
            ))}
            <form
              className="flex flex-wrap items-end gap-2"
              data-print-hide
              onSubmit={(e) => {
                e.preventDefault();
                void save({
                  weeklyReport: weekly,
                  goals: [...goals.filter((x) => x.metric !== metric), { metric, target }],
                });
              }}
            >
              <Select
                aria-label="Goal"
                value={metric}
                onChange={(e) => setMetric(e.target.value as GoalMetric)}
                className="h-9 w-44"
              >
                {GOAL_METRICS.map((m) => (
                  <option key={m} value={m}>
                    {GOAL_LABELS[m]}
                  </option>
                ))}
              </Select>
              <Input
                aria-label="Target per month"
                type="number"
                min={1}
                className="h-9 w-24"
                value={target}
                onChange={(e) => setTarget(Math.max(1, Number(e.target.value) || 1))}
              />
              <Button type="submit" size="sm" variant="outline">
                Set goal
              </Button>
            </form>
            <label
              className="flex items-center gap-2 border-t border-line pt-3 text-sm"
              data-print-hide
            >
              <Switch
                checked={weekly}
                onCheckedChange={(on) => void save({ weeklyReport: on, goals })}
                aria-label="Weekly email report"
              />
              Email me a summary every Monday morning
            </label>
            {message ? (
              <p
                className={cn(
                  'text-sm',
                  message.tone === 'danger' ? 'text-danger' : 'text-success',
                )}
              >
                {message.text}
              </p>
            ) : null}
          </div>
        </ChartCard>
      </div>
    </Section>
  );
}

/** The member's analytics dashboard: KPIs, card, communication, referrals, points and more. */
export function MemberDashboard() {
  const today = istDate();
  const [range, setRange] = useState({ from: addDays(today, -29), to: today });
  const [compare, setCompare] = useState(true);
  const dashboard = useApi(
    () =>
      api.get<Dashboard>('/v1/analytics/me/dashboard', { from: range.from, to: range.to, compare }),
    [range.from, range.to, compare],
  );
  const preferences = useApi(
    () => api.get<AnalyticsPreferencesView>('/v1/analytics/me/preferences'),
    [],
  );
  const { reload } = dashboard;

  // Refresh every minute while the page is visible.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [reload]);

  const d = dashboard.data;
  const kpis = useMemo(() => d?.kpis ?? [], [d]);

  return (
    <div className="space-y-8">
      <Controls
        range={range}
        setRange={setRange}
        compare={compare}
        setCompare={setCompare}
        onRefresh={() => void reload()}
        generatedAt={d?.generatedAt ?? null}
        loading={dashboard.loading}
      />
      <p className="hidden text-sm print:block">
        Report for {range.from} to {range.to}
      </p>
      {dashboard.error && !d ? (
        <ErrorState error={dashboard.error} onRetry={() => void reload()} />
      ) : !d ? (
        <Skeleton />
      ) : (
        <>
          {dashboard.error ? (
            <Alert tone="warning">Showing the last numbers: {errorMessage(dashboard.error)}</Alert>
          ) : null}
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {kpis.map((k) => (
              <KpiTile key={k.key} kpi={k} />
            ))}
          </dl>
          <CardPerformance d={d} compare={compare} />
          <Communication d={d} />
          <Referrals d={d} />
          <Testimonials />
          <Points d={d} />
          <Network d={d} />
          {preferences.data || preferences.error ? (
            <Insights
              key={preferences.data?.lastReportAt ?? 'p'}
              d={d}
              preferences={preferences.data}
              onSaved={() => void reload()}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
