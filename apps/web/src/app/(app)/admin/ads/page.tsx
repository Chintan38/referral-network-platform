'use client';

/* eslint-disable @next/next/no-img-element */
import {
  AD_AUDIENCES,
  AD_PRICING,
  AD_PRICING_LABELS,
  AD_STATUSES,
  formatRupees,
  type AdInput,
  type AdPlacementView,
  type AdsReport,
  type AdView,
  type AdvertiserView,
  type BusinessGroupView,
} from '@rnp/shared';
import { Upload } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import {
  BarList,
  ChartCard,
  EmptyChart,
  SERIES,
  TrendChart,
  percent,
  shortDate,
} from '@/components/analytics/charts';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { EmptyState, ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { api } from '@/lib/api-client';
import { useLookups } from '@/lib/lookups';
import { errorMessage, useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

const STATUS_TONE = {
  DRAFT: 'neutral',
  ACTIVE: 'success',
  PAUSED: 'warning',
  ENDED: 'neutral',
} as const;

function Field({
  id,
  label,
  children,
  hint,
}: {
  id: string;
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

/** Local date-time input value (India time) for an ISO instant. */
function toLocal(iso: string | null): string {
  if (!iso) return '';
  return new Date(Date.parse(iso) + 330 * 60_000).toISOString().slice(0, 16);
}

function fromLocal(value: string): string | null {
  return value ? new Date(`${value}:00+05:30`).toISOString() : null;
}

function MultiSelect({
  id,
  label,
  options,
  value,
  onChange,
}: {
  id: string;
  label: string;
  options: Array<{ id: string; name: string }>;
  value: string[];
  onChange: (v: string[]) => void;
}) {
  return (
    <Field id={id} label={label} hint="Ctrl or Cmd to pick several; none = any">
      <select
        id={id}
        multiple
        value={value}
        onChange={(e) => onChange([...e.target.selectedOptions].map((o) => o.value))}
        className="h-28 w-full rounded-[var(--radius-control)] border border-input bg-surface px-2 text-sm"
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </Field>
  );
}

function AdForm({
  initial,
  advertisers,
  placements,
  onSaved,
  onCancel,
}: {
  initial: AdView | null;
  advertisers: AdvertiserView[];
  placements: AdPlacementView[];
  onSaved: () => void;
  onCancel: () => void;
}) {
  const { lookups } = useLookups();
  const groups = useApi(() => api.get<{ items: BusinessGroupView[] }>('/v1/master/groups'), []);
  const [ad, setAd] = useState<AdInput>(
    initial ?? {
      advertiserId: advertisers[0]?.id ?? '',
      title: '',
      body: '',
      imageFileId: null,
      targetUrl: 'https://',
      ctaLabel: 'Learn more',
      placements: [placements[0]?.key ?? 'dashboard'],
      targeting: { audience: 'everyone', cityIds: [], categoryIds: [], groupIds: [] },
      status: 'DRAFT',
      startsAt: new Date().toISOString(),
      endsAt: null,
      weight: 1,
      frequencyCap: 3,
      pricing: 'FLAT',
      ratePaise: 0,
    },
  );
  const [imageUrl, setImageUrl] = useState(initial?.imageUrl ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<AdInput>) => setAd((a) => ({ ...a, ...patch }));
  const target = (patch: Partial<AdInput['targeting']>) =>
    set({ targeting: { ...ad.targeting, ...patch } });

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (initial) await api.patch(`/v1/admin/ads/${initial.id}`, ad);
      else await api.post('/v1/admin/ads', ad);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <form className="space-y-4" onSubmit={(e) => void save(e)}>
        <h2 className="font-semibold">{initial ? `Edit "${initial.title}"` : 'New ad'}</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field id="ad-advertiser" label="Advertiser">
            <Select
              id="ad-advertiser"
              value={ad.advertiserId}
              onChange={(e) => set({ advertiserId: e.target.value })}
              required
            >
              {advertisers.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="ad-title" label="Headline">
            <Input
              id="ad-title"
              value={ad.title}
              maxLength={60}
              required
              onChange={(e) => set({ title: e.target.value })}
            />
          </Field>
          <Field id="ad-cta" label="Button text">
            <Input
              id="ad-cta"
              value={ad.ctaLabel}
              maxLength={24}
              onChange={(e) => set({ ctaLabel: e.target.value })}
            />
          </Field>
          <Field id="ad-body" label="Text">
            <Input
              id="ad-body"
              value={ad.body}
              maxLength={200}
              onChange={(e) => set({ body: e.target.value })}
            />
          </Field>
          <Field id="ad-url" label="Link (https)">
            <Input
              id="ad-url"
              type="url"
              value={ad.targetUrl}
              onChange={(e) => set({ targetUrl: e.target.value })}
              required
            />
          </Field>
          <div className="space-y-1.5">
            <span className="text-sm font-medium">Picture</span>
            <div className="flex items-center gap-2">
              {imageUrl ? (
                <img src={imageUrl} alt="" className="size-10 rounded object-cover" />
              ) : null}
              <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-sm font-medium hover:bg-accent">
                <Upload className="size-4" aria-hidden="true" /> Upload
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
                      const up = await api.request<{ fileId: string; url: string }>(
                        'POST',
                        '/v1/admin/ads/uploads',
                        { form },
                      );
                      set({ imageFileId: up.fileId });
                      setImageUrl(up.url);
                    } catch (err) {
                      setError(errorMessage(err));
                    }
                  }}
                />
              </label>
            </div>
          </div>
        </div>
        <fieldset className="flex flex-wrap gap-4">
          <legend className="mb-1 text-sm font-medium">Where it shows</legend>
          {placements.map((p) => (
            <label key={p.key} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={ad.placements.includes(p.key)}
                onChange={(e) =>
                  set({
                    placements: e.target.checked
                      ? [...ad.placements, p.key]
                      : ad.placements.filter((k) => k !== p.key),
                  })
                }
              />
              {p.name}
            </label>
          ))}
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-4">
          <Field id="ad-audience" label="Who sees it">
            <Select
              id="ad-audience"
              value={ad.targeting.audience}
              onChange={(e) =>
                target({ audience: e.target.value as AdInput['targeting']['audience'] })
              }
            >
              {AD_AUDIENCES.map((a) => (
                <option key={a} value={a}>
                  {a === 'everyone' ? 'Everyone' : a === 'members' ? 'Signed-in members' : 'Guests'}
                </option>
              ))}
            </Select>
          </Field>
          <MultiSelect
            id="ad-cities"
            label="Cities (members)"
            options={(lookups?.cities ?? []).map((c) => ({ id: c.id, name: c.name }))}
            value={ad.targeting.cityIds}
            onChange={(v) => target({ cityIds: v })}
          />
          <MultiSelect
            id="ad-categories"
            label="Business categories"
            options={(lookups?.businessCategories ?? []).map((c) => ({ id: c.id, name: c.name }))}
            value={ad.targeting.categoryIds}
            onChange={(v) => target({ categoryIds: v })}
          />
          <MultiSelect
            id="ad-groups"
            label="Business groups"
            options={(groups.data?.items ?? []).map((g) => ({ id: g.id, name: g.name }))}
            value={ad.targeting.groupIds}
            onChange={(v) => target({ groupIds: v })}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <Field id="ad-start" label="Starts (India time)">
            <Input
              id="ad-start"
              type="datetime-local"
              value={toLocal(ad.startsAt)}
              onChange={(e) => set({ startsAt: fromLocal(e.target.value) ?? ad.startsAt })}
            />
          </Field>
          <Field id="ad-end" label="Ends (optional)">
            <Input
              id="ad-end"
              type="datetime-local"
              value={toLocal(ad.endsAt)}
              onChange={(e) => set({ endsAt: fromLocal(e.target.value) })}
            />
          </Field>
          <Field id="ad-cap" label="Times one person sees it a day">
            <Input
              id="ad-cap"
              type="number"
              min={1}
              max={100}
              value={ad.frequencyCap}
              onChange={(e) => set({ frequencyCap: Number(e.target.value) || 1 })}
            />
          </Field>
          <Field id="ad-weight" label="Weight (1–10)" hint="Share when several ads fit">
            <Input
              id="ad-weight"
              type="number"
              min={1}
              max={10}
              value={ad.weight}
              onChange={(e) => set({ weight: Number(e.target.value) || 1 })}
            />
          </Field>
          <Field id="ad-pricing" label="Pricing">
            <Select
              id="ad-pricing"
              value={ad.pricing}
              onChange={(e) => set({ pricing: e.target.value as AdInput['pricing'] })}
            >
              {AD_PRICING.map((p) => (
                <option key={p} value={p}>
                  {AD_PRICING_LABELS[p]}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="ad-rate" label="Rate in ₹ (before GST)">
            <Input
              id="ad-rate"
              type="number"
              min={0}
              step="0.01"
              value={ad.ratePaise / 100}
              onChange={(e) => set({ ratePaise: Math.round(Number(e.target.value || 0) * 100) })}
            />
          </Field>
          <Field id="ad-status" label="Status">
            <Select
              id="ad-status"
              value={ad.status}
              onChange={(e) => set({ status: e.target.value as AdInput['status'] })}
            >
              {AD_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s.charAt(0) + s.slice(1).toLowerCase()}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save ad'}
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </Panel>
  );
}

function AdsTab() {
  const ads = useApi(() => api.get<{ items: AdView[] }>('/v1/admin/ads'), []);
  const advertisers = useApi(
    () => api.get<{ items: AdvertiserView[] }>('/v1/admin/ad-advertisers'),
    [],
  );
  const placements = useApi(
    () => api.get<{ items: AdPlacementView[] }>('/v1/admin/ad-placements'),
    [],
  );
  const [editing, setEditing] = useState<AdView | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (ads.error) return <ErrorState error={ads.error} onRetry={() => void ads.reload()} />;
  if (!ads.data || !advertisers.data || !placements.data) return <LoadingList rows={3} />;
  const setStatus = async (ad: AdView, status: AdView['status']) => {
    setError(null);
    try {
      await api.patch(`/v1/admin/ads/${ad.id}`, { status });
      await ads.reload();
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <div className="space-y-4">
      {advertisers.data.items.length === 0 ? (
        <Alert>Add an advertiser first (Advertisers tab).</Alert>
      ) : editing ? (
        <AdForm
          key={editing === 'new' ? 'new' : editing.id}
          initial={editing === 'new' ? null : editing}
          advertisers={advertisers.data.items}
          placements={placements.data.items}
          onCancel={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void ads.reload();
          }}
        />
      ) : (
        <Button onClick={() => setEditing('new')}>New ad</Button>
      )}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {ads.data.items.length === 0 ? (
        <EmptyState title="No ads yet" />
      ) : (
        <ul className="space-y-2">
          {ads.data.items.map((ad) => (
            <li key={ad.id}>
              <Panel className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  {ad.imageUrl ? (
                    <img src={ad.imageUrl} alt="" className="size-12 rounded object-cover" />
                  ) : null}
                  <div className="min-w-0">
                    <p className="font-medium">
                      {ad.title}{' '}
                      <Badge tone={STATUS_TONE[ad.status]}>{ad.status.toLowerCase()}</Badge>
                    </p>
                    <p className="text-sm text-muted">
                      {ad.advertiserName} · {ad.placements.join(', ')} ·{' '}
                      {ad.impressions.toLocaleString('en-IN')} impressions ·{' '}
                      {ad.clicks.toLocaleString('en-IN')} clicks · CTR{' '}
                      {percent(ad.impressions ? ad.clicks / ad.impressions : null, 1)}
                    </p>
                  </div>
                </div>
                <div className="flex gap-2">
                  {ad.status === 'ACTIVE' ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void setStatus(ad, 'PAUSED')}
                    >
                      Pause
                    </Button>
                  ) : ad.status !== 'ENDED' ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void setStatus(ad, 'ACTIVE')}
                    >
                      Start
                    </Button>
                  ) : null}
                  <Button size="sm" variant="ghost" onClick={() => setEditing(ad)}>
                    Edit
                  </Button>
                </div>
              </Panel>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AdvertisersTab() {
  const advertisers = useApi(
    () => api.get<{ items: AdvertiserView[] }>('/v1/admin/ad-advertisers'),
    [],
  );
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [gstin, setGstin] = useState('');
  const [error, setError] = useState<string | null>(null);
  async function add(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await api.post('/v1/admin/ad-advertisers', {
        name,
        ...(email ? { contactEmail: email } : {}),
        ...(phone ? { contactPhone: phone } : {}),
        ...(gstin ? { gstin } : {}),
      });
      setName('');
      setEmail('');
      setPhone('');
      setGstin('');
      await advertisers.reload();
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  const toggle = async (a: AdvertiserView) => {
    await api.patch(`/v1/admin/ad-advertisers/${a.id}`, { isActive: !a.isActive });
    await advertisers.reload();
  };
  return (
    <div className="space-y-4">
      <Panel>
        <form
          className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_1fr_auto] sm:items-end"
          onSubmit={(e) => void add(e)}
        >
          <Field id="adv-name" label="Advertiser">
            <Input
              id="adv-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              minLength={2}
            />
          </Field>
          <Field id="adv-email" label="Contact email">
            <Input
              id="adv-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field id="adv-phone" label="Phone">
            <Input id="adv-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          <Field id="adv-gstin" label="GSTIN">
            <Input
              id="adv-gstin"
              value={gstin}
              onChange={(e) => setGstin(e.target.value.toUpperCase())}
              maxLength={15}
            />
          </Field>
          <Button type="submit">Add</Button>
        </form>
        {error ? (
          <Alert tone="danger" className="mt-3">
            {error}
          </Alert>
        ) : null}
      </Panel>
      {!advertisers.data ? (
        <LoadingList rows={2} />
      ) : (
        <ul className="space-y-2">
          {advertisers.data.items.map((a) => (
            <li key={a.id}>
              <Panel className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="font-medium">{a.name}</span>
                  <span className="block text-sm text-muted">
                    {[a.contactEmail, a.contactPhone, a.gstin].filter(Boolean).join(' · ') ||
                      'No contact details'}{' '}
                    · {a.ads} ads
                  </span>
                </span>
                <label className="flex items-center gap-2 text-sm">
                  <Switch
                    checked={a.isActive}
                    onCheckedChange={() => void toggle(a)}
                    aria-label={`${a.name} active`}
                  />{' '}
                  Active
                </label>
              </Panel>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PlacementsTab() {
  const placements = useApi(
    () => api.get<{ items: AdPlacementView[] }>('/v1/admin/ad-placements'),
    [],
  );
  const update = async (p: AdPlacementView, patch: Partial<AdPlacementView>) => {
    await api.patch(`/v1/admin/ad-placements/${p.id}`, patch);
    await placements.reload();
  };
  if (!placements.data) return <LoadingList rows={2} />;
  return (
    <ul className="space-y-2">
      {placements.data.items.map((p) => (
        <li key={p.id}>
          <Panel className="flex flex-wrap items-center justify-between gap-3">
            <span>
              <span className="font-medium">{p.name}</span>
              <span className="block text-sm text-muted">{p.description}</span>
            </span>
            <span className="flex items-center gap-4">
              <label className="flex items-center gap-2 text-sm">
                Ads at once
                <Input
                  type="number"
                  min={0}
                  max={5}
                  className="h-9 w-16"
                  defaultValue={p.maxAds}
                  onBlur={(e) => {
                    const v = Number(e.target.value);
                    if (v !== p.maxAds) void update(p, { maxAds: v });
                  }}
                  aria-label={`${p.name}: ads at once`}
                />
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={p.isActive}
                  onCheckedChange={(on) => void update(p, { isActive: on })}
                  aria-label={`${p.name} on`}
                />{' '}
                On
              </label>
            </span>
          </Panel>
        </li>
      ))}
    </ul>
  );
}

function PerformanceTab() {
  const report = useApi(() => api.get<AdsReport>('/v1/admin/ads/report'), []);
  if (report.error) return <ErrorState error={report.error} onRetry={() => void report.reload()} />;
  if (!report.data) return <LoadingList rows={3} />;
  const r = report.data;
  const series = [
    { key: 'impressions', label: 'Impressions', color: SERIES[0] },
    { key: 'clicks', label: 'Clicks', color: SERIES[1] },
  ];
  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ['Impressions', r.totals.impressions.toLocaleString('en-IN')],
          ['Clicks', r.totals.clicks.toLocaleString('en-IN')],
          ['Click-through rate', percent(r.totals.ctr, 2)],
          ['Ad revenue (before GST)', formatRupees(r.totals.revenuePaise)],
        ].map(([label, value]) => (
          <div
            key={label}
            className="rounded-[var(--radius-panel)] border border-line bg-surface p-3"
          >
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <ChartCard
        title="Last 30 days"
        legend={series}
        table={{
          columns: ['Date', 'Impressions', 'Clicks'],
          rows: r.daily.map((d) => [shortDate(d.date), d.impressions, d.clicks]),
        }}
      >
        {r.totals.impressions === 0 ? (
          <EmptyChart />
        ) : (
          <TrendChart data={r.daily} xKey="date" series={series} />
        )}
      </ChartCard>
      <ChartCard
        title="By placement"
        table={{
          columns: ['Placement', 'Impressions', 'Clicks'],
          rows: r.byPlacement.map((p) => [p.name, p.impressions, p.clicks]),
        }}
      >
        <BarList
          items={r.byPlacement.map((p) => ({
            label: p.name,
            value: p.impressions,
            hint: `(${p.clicks} clicks)`,
          }))}
        />
      </ChartCard>
      <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-line bg-surface">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Performance per ad</caption>
          <thead className="border-b border-line text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Ad</th>
              <th className="px-3 py-2 text-right font-medium">Impressions</th>
              <th className="px-3 py-2 text-right font-medium">Clicks</th>
              <th className="px-3 py-2 text-right font-medium">CTR</th>
              <th className="px-3 py-2 text-right font-medium">Revenue</th>
            </tr>
          </thead>
          <tbody>
            {r.byAd.map((a) => (
              <tr key={a.id} className="border-b border-line last:border-0">
                <td className="px-3 py-2">
                  {a.title} <span className="text-muted">· {a.advertiser}</span>
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {a.impressions.toLocaleString('en-IN')}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {a.clicks.toLocaleString('en-IN')}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{percent(a.ctr, 1)}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {formatRupees(a.revenuePaise)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const TABS = [
  ['ads', 'Ads'],
  ['advertisers', 'Advertisers'],
  ['placements', 'Placements'],
  ['performance', 'Performance'],
] as const;

function AdsAdmin() {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('ads');
  return (
    <>
      <PageHeader
        title="Ads"
        description="Sponsored placements on the dashboard, the public Ask search and Browse. Every ad is labelled Sponsored. Counts are updated every minute."
      />
      <div role="tablist" aria-label="Ads" className="mb-4 flex flex-wrap gap-2">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            type="button"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cn(
              'h-9 rounded-full border px-4 text-sm font-medium',
              tab === key ? 'border-brand bg-brand text-white' : 'border-line bg-surface',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'ads' ? (
        <AdsTab />
      ) : tab === 'advertisers' ? (
        <AdvertisersTab />
      ) : tab === 'placements' ? (
        <PlacementsTab />
      ) : (
        <PerformanceTab />
      )}
    </>
  );
}

export default function AdminAdsPage() {
  return (
    <RequirePermission permission="ads.manage">
      <AdsAdmin />
    </RequirePermission>
  );
}
