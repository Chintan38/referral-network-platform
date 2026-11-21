'use client';

import {
  ANALYTICS_PRESETS,
  CARD_ORDER_STATUS_LABELS,
  addDays,
  istDate,
  type AdminAnalyticsOverview,
  type AdminCardReport,
  type AdminGroupReport,
  type AdminStats,
  type BusinessGroupView,
  type CardOrderStatus,
  type GroupReportFigures,
} from '@rnp/shared';
import { Download } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  BarList,
  ChartCard,
  EmptyChart,
  SERIES,
  TrendChart,
  formatNumber,
  percent,
  shortDate,
} from '@/components/analytics/charts';
import { Leaderboard } from '@/components/leaderboard';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { ErrorState, LoadingList } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

type Range = { from: string; to: string };

function rupees(value: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value);
}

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

function Section({
  title,
  id,
  children,
  action,
}: {
  title: string;
  id: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="text-lg font-semibold">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function RangePicker({ range, setRange }: { range: Range; setRange: (r: Range) => void }) {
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
    </div>
  );
}

function ExportLink({ href, label }: { href: string; label: string }) {
  return (
    <Button asChild size="sm" variant="outline" data-print-hide>
      <a href={href} download>
        <Download aria-hidden="true" /> {label}
      </a>
    </Button>
  );
}

function Overview({ range, canExport }: { range: Range; canExport: boolean }) {
  const overview = useApi(
    () => api.get<AdminAnalyticsOverview>('/v1/admin/analytics/overview', range),
    [range.from, range.to],
  );
  if (overview.error)
    return <ErrorState error={overview.error} onRetry={() => void overview.reload()} />;
  if (!overview.data) return <LoadingList rows={3} />;
  const o = overview.data;
  const userSeries = [
    { key: 'active', label: 'Active members', color: SERIES[0] },
    { key: 'registered', label: 'New members', color: SERIES[1] },
  ];
  const networkSeries = [
    { key: 'asks', label: 'Asks', color: SERIES[0] },
    { key: 'introductions', label: 'Introductions', color: SERIES[1] },
    { key: 'deals', label: 'Deals closed', color: SERIES[2] },
  ];
  return (
    <>
      <Section
        title="Members"
        id="admin-users"
        action={
          canExport ? (
            <ExportLink
              label="Export CSV"
              href={`/v1/admin/analytics/export?report=overview&from=${range.from}&to=${range.to}`}
            />
          ) : null
        }
      >
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Stat label="New members" value={formatNumber(o.users.registered)} />
          <Stat label="Active on the last day" value={formatNumber(o.users.activeLastDay)} />
          <Stat label="Daily active (average)" value={formatNumber(o.users.averageDailyActive)} />
          <Stat
            label="Monthly active"
            value={formatNumber(o.users.monthlyActive)}
            hint="30 days up to the end of the range"
          />
          <Stat
            label="Stickiness"
            value={percent(o.users.stickiness)}
            hint="daily ÷ monthly active"
          />
        </dl>
        <ChartCard
          title="Growth and activity"
          legend={userSeries}
          table={{
            columns: ['Date', 'Active', 'New'],
            rows: o.users.daily.map((d) => [shortDate(d.date), d.active, d.registered]),
          }}
        >
          {o.users.daily.every((d) => d.active + d.registered === 0) ? (
            <EmptyChart />
          ) : (
            <TrendChart data={o.users.daily} xKey="date" series={userSeries} />
          )}
        </ChartCard>
      </Section>

      <Section title="Network" id="admin-network">
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Stat label="Asks" value={formatNumber(o.network.asks)} />
          <Stat
            label="Match rate"
            value={percent(o.network.matchRate)}
            hint={`${formatNumber(o.network.asksMatched)} asks reached someone`}
          />
          <Stat label="Introductions" value={formatNumber(o.network.introductions)} />
          <Stat
            label="Introduction success"
            value={percent(o.network.successRate)}
            hint={`of ${formatNumber(o.network.introsCompleted)} completed`}
          />
          <Stat
            label="Deals closed"
            value={formatNumber(o.network.deals)}
            hint={rupees(o.network.businessValue)}
          />
          <Stat label="Chat messages" value={formatNumber(o.network.messages)} />
        </dl>
        <ChartCard
          title="Asks, introductions and deals per day"
          legend={networkSeries}
          table={{
            columns: ['Date', 'Asks', 'Introductions', 'Deals'],
            rows: o.network.daily.map((d) => [shortDate(d.date), d.asks, d.introductions, d.deals]),
          }}
        >
          {o.network.daily.every((d) => d.asks + d.introductions + d.deals === 0) ? (
            <EmptyChart />
          ) : (
            <TrendChart data={o.network.daily} xKey="date" series={networkSeries} />
          )}
        </ChartCard>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <Stat label="Gives added" value={formatNumber(o.engagement.connections)} />
          <Stat label="Testimonials approved" value={formatNumber(o.engagement.testimonials)} />
          <Stat label="Points earned" value={formatNumber(o.engagement.points)} />
        </dl>
      </Section>

      <Section title="Digital cards" id="admin-cards">
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Card views" value={formatNumber(o.cards.views)} />
          <Stat label="Contact actions" value={formatNumber(o.cards.contactActions)} />
          <Stat label="Inquiries" value={formatNumber(o.cards.leads)} />
          <Stat label="Appointments" value={formatNumber(o.cards.appointments)} />
        </dl>
        <CardsExtras range={range} />
      </Section>
    </>
  );
}

/** Theme usage and NFC orders come from the cards module (shown when the admin may see them). */
function CardsExtras({ range }: { range: Range }) {
  const { can } = useAuth();
  const report = useApi(
    () =>
      can('cards.reports')
        ? api.get<AdminCardReport>('/v1/admin/cards/report')
        : Promise.resolve(null),
    [range.from],
  );
  if (!report.data) return null;
  const r = report.data;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <ChartCard
        title="Theme usage"
        description="Cards per theme"
        table={{
          columns: ['Theme', 'Cards', 'Published'],
          rows: r.themes.map((t) => [t.name, t.usage.cards, t.usage.published]),
        }}
      >
        <BarList
          items={[...r.themes]
            .sort((a, b) => b.usage.cards - a.usage.cards)
            .slice(0, 8)
            .map((t) => ({ label: t.name, value: t.usage.cards }))}
        />
      </ChartCard>
      <ChartCard
        title="NFC and card orders by status"
        table={{
          columns: ['Status', 'Orders'],
          rows: Object.entries(r.ordersByStatus).map(([s, n]) => [
            CARD_ORDER_STATUS_LABELS[s as CardOrderStatus],
            n ?? 0,
          ]),
        }}
      >
        <BarList
          items={(Object.keys(CARD_ORDER_STATUS_LABELS) as CardOrderStatus[])
            .filter((s) => s !== 'DRAFT')
            .map((s) => ({ label: CARD_ORDER_STATUS_LABELS[s], value: r.ordersByStatus[s] ?? 0 }))}
        />
      </ChartCard>
    </div>
  );
}

function Moderation() {
  const { can } = useAuth();
  const stats = useApi(
    () => (can('admin.stats') ? api.get<AdminStats>('/v1/admin/stats') : Promise.resolve(null)),
    [],
  );
  if (!stats.data) return null;
  const s = stats.data;
  return (
    <Section title="Queues" id="admin-queues">
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Open reports"
          value={formatNumber(s.moderation.openReports)}
          hint="moderation queue"
        />
        <Stat label="Open support tickets" value={formatNumber(s.support.openTickets)} />
        <Stat
          label="Waiting for approval"
          value={formatNumber(s.users.pendingApproval)}
          hint="new members"
        />
        <Stat label="Blocked members" value={formatNumber(s.users.blocked)} />
      </dl>
    </Section>
  );
}

const FIGURES: Array<[keyof GroupReportFigures, string]> = [
  ['members', 'Members'],
  ['activeMembers', 'Active'],
  ['asks', 'Asks'],
  ['referralsGiven', 'Referrals given'],
  ['referralsReceived', 'Referrals received'],
  ['deals', 'Deals'],
  ['businessValue', 'Business value'],
  ['cardViews', 'Card views'],
  ['leads', 'Inquiries'],
  ['points', 'Points'],
];

function GroupReports({ range, canExport }: { range: Range; canExport: boolean }) {
  const groups = useApi(() => api.get<{ items: BusinessGroupView[] }>('/v1/master/groups'), []);
  const [groupId, setGroupId] = useState('');
  const [cityId, setCityId] = useState('');
  const [chapterId, setChapterId] = useState('');
  const group = groups.data?.items.find((g) => g.id === groupId);
  const cities = group?.cities ?? [];
  const chapters = cities.filter((c) => !cityId || c.city.id === cityId).flatMap((c) => c.chapters);
  const query = {
    groupId,
    ...(cityId ? { cityId } : {}),
    ...(chapterId ? { chapterId } : {}),
    from: range.from,
    to: range.to,
  };
  const report = useApi(
    () =>
      groupId
        ? api.get<AdminGroupReport>('/v1/admin/analytics/groups', query)
        : Promise.resolve(null),
    [groupId, cityId, chapterId, range.from, range.to],
  );
  const exportHref = `/v1/admin/analytics/export?report=groups&${new URLSearchParams(query).toString()}`;
  return (
    <Section
      title="Group and chapter reports"
      id="admin-groups"
      action={canExport && groupId ? <ExportLink label="Export CSV" href={exportHref} /> : null}
    >
      <div className="flex flex-wrap gap-2" data-print-hide>
        <Select
          aria-label="Group"
          className="w-52"
          value={groupId}
          onChange={(e) => {
            setGroupId(e.target.value);
            setCityId('');
            setChapterId('');
          }}
        >
          <option value="">Choose a group</option>
          {(groups.data?.items ?? []).map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </Select>
        <Select
          aria-label="City"
          className="w-44"
          value={cityId}
          disabled={!group}
          onChange={(e) => {
            setCityId(e.target.value);
            setChapterId('');
          }}
        >
          <option value="">All cities</option>
          {cities.map((c) => (
            <option key={c.city.id} value={c.city.id}>
              {c.city.name}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Chapter"
          className="w-44"
          value={chapterId}
          disabled={!group}
          onChange={(e) => setChapterId(e.target.value)}
        >
          <option value="">All chapters</option>
          {chapters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </div>
      {!groupId ? (
        <EmptyChart text="Choose a group to see its report." />
      ) : report.error ? (
        <ErrorState error={report.error} onRetry={() => void report.reload()} />
      ) : !report.data ? (
        <LoadingList rows={2} />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {FIGURES.map(([key, label]) => (
              <Stat
                key={key}
                label={label}
                value={
                  key === 'businessValue'
                    ? rupees(report.data!.totals[key])
                    : formatNumber(report.data!.totals[key])
                }
              />
            ))}
          </dl>
          {report.data.chapters.length > 0 ? (
            <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-line bg-surface">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Figures per chapter</caption>
                <thead className="border-b border-line text-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">Chapter</th>
                    {FIGURES.map(([key, label]) => (
                      <th key={key} className="px-3 py-2 text-right font-medium">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.data.chapters.map((c) => (
                    <tr key={c.chapterId} className="border-b border-line last:border-0">
                      <td className="px-3 py-2">
                        {c.chapterName} <span className="text-muted">{c.cityName}</span>
                      </td>
                      {FIGURES.map(([key]) => (
                        <td key={key} className="px-3 py-2 text-right tabular-nums">
                          {key === 'businessValue' ? rupees(c[key]) : formatNumber(c[key])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          <p className="text-xs text-muted">
            Verified members only. A deal between two members of the same scope counts for each.
          </p>
        </>
      )}
    </Section>
  );
}

function AdminAnalytics() {
  const { can } = useAuth();
  const today = istDate();
  const [range, setRange] = useState<Range>({ from: addDays(today, -29), to: today });
  const canExport = can('analytics.export');
  return (
    <>
      <PageHeader
        title="Analytics"
        description="Platform numbers from daily rollups. Aggregates only: no member is identified and no contact details are shown."
        actions={
          <Button variant="outline" onClick={() => window.print()} data-print-hide>
            Save as PDF
          </Button>
        }
      />
      <div className="space-y-8">
        <RangePicker range={range} setRange={setRange} />
        <Overview range={range} canExport={canExport} />
        <Moderation />
        <GroupReports range={range} canExport={canExport} />
        <section aria-label="Leaderboards" className="space-y-3">
          <h2 className="text-lg font-semibold">City and group leaderboards</h2>
          <Leaderboard title="Top members by points" />
        </section>
      </div>
    </>
  );
}

export default function AdminAnalyticsPage() {
  return (
    <RequirePermission permission="analytics.platform">
      <AdminAnalytics />
    </RequirePermission>
  );
}
