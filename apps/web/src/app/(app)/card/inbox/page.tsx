'use client';

import {
  type CardDailyStats,
  type AppointmentStatus,
  type AppointmentView,
  type CardEventType,
  type CardLeadView,
  type CardStats,
  type LeadStatus,
} from '@rnp/shared';
import Link from 'next/link';
import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';

const EVENT_LABELS: Array<[CardEventType, string]> = [
  ['VIEW', 'Views'],
  ['CALL', 'Calls'],
  ['WHATSAPP', 'WhatsApp'],
  ['EMAIL', 'Emails'],
  ['SAVE_CONTACT', 'Contacts saved'],
  ['SHARE', 'Shares'],
  ['DIRECTIONS', 'Directions'],
  ['WEBSITE', 'Website visits'],
];

const LEAD_TONE: Record<LeadStatus, 'brand' | 'neutral' | 'success'> = {
  NEW: 'brand',
  CONTACTED: 'neutral',
  CLOSED: 'success',
};
const APPOINTMENT_TONE: Record<AppointmentStatus, 'warning' | 'success' | 'neutral' | 'danger'> = {
  REQUESTED: 'warning',
  CONFIRMED: 'success',
  DECLINED: 'danger',
  CANCELLED: 'neutral',
};

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });

function ReachLinks({ email, phone }: { email: string | null; phone: string | null }) {
  return (
    <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[15px]">
      {phone ? (
        <a className="underline" href={`tel:${phone.replace(/[^+0-9]/g, '')}`}>
          {phone}
        </a>
      ) : null}
      {email ? (
        <a className="underline" href={`mailto:${email}`}>
          {email}
        </a>
      ) : null}
    </p>
  );
}

const SOURCE_LABELS: Record<string, string> = {
  link: 'Link',
  qr: 'QR code',
  nfc: 'NFC tap',
  whatsapp: 'WhatsApp',
  search: 'Search',
  other: 'Other',
};

function Shares({
  title,
  counts,
  labels,
}: {
  title: string;
  counts: Record<string, number>;
  labels?: Record<string, string>;
}) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return (
    <div className="rounded-[var(--radius-panel)] border border-line bg-surface p-3">
      <h3 className="mb-2 text-sm font-medium">{title}</h3>
      {total === 0 ? (
        <p className="text-sm text-muted">No visits yet.</p>
      ) : (
        <ul className="space-y-1.5">
          {Object.entries(counts)
            .sort((a, b) => b[1] - a[1])
            .map(([key, value]) => (
              <li key={key} className="text-sm">
                <span className="flex justify-between">
                  <span>{labels?.[key] ?? key.charAt(0).toUpperCase() + key.slice(1)}</span>
                  <span className="tabular-nums text-muted">
                    {value} ({Math.round((value / total) * 100)}%)
                  </span>
                </span>
                <span className="mt-0.5 block h-1.5 rounded-full bg-line">
                  <span
                    className="block h-1.5 rounded-full bg-brand"
                    style={{ width: `${(value / total) * 100}%` }}
                  />
                </span>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}

/** Views and taps per day for the last 30 days, as bars (with a table for screen readers). */
function DailyChart({ data }: { data: CardDailyStats }) {
  const max = Math.max(1, ...data.days.map((d) => d.views + d.taps));
  return (
    <div className="space-y-3">
      <div className="rounded-[var(--radius-panel)] border border-line bg-surface p-3">
        <div className="mb-2 flex flex-wrap gap-4 text-sm">
          <span className="flex items-center gap-1.5">
            <span className="size-3 rounded-sm bg-brand" aria-hidden="true" /> Views
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-3 rounded-sm bg-brand/40" aria-hidden="true" /> Taps
          </span>
        </div>
        <div className="flex h-32 items-end gap-[3px]" aria-hidden="true">
          {data.days.map((d) => (
            <div
              key={d.date}
              className="flex flex-1 flex-col justify-end"
              title={`${d.date}: ${d.views} views, ${d.taps} taps, ${d.saves} saves, ${d.leads} leads`}
            >
              <div
                className="rounded-t-sm bg-brand/40"
                style={{ height: `${(d.taps / max) * 100}%` }}
              />
              <div className="bg-brand" style={{ height: `${(d.views / max) * 100}%` }} />
            </div>
          ))}
        </div>
        <div className="mt-1 flex justify-between text-xs text-muted" aria-hidden="true">
          <span>{data.days[0]?.date}</span>
          <span>{data.days[data.days.length - 1]?.date}</span>
        </div>
        <table className="sr-only">
          <caption>Views, taps, saves and leads per day</caption>
          <thead>
            <tr>
              <th>Date</th>
              <th>Views</th>
              <th>Taps</th>
              <th>Saves</th>
              <th>Leads</th>
            </tr>
          </thead>
          <tbody>
            {data.days.map((d) => (
              <tr key={d.date}>
                <td>{d.date}</td>
                <td>{d.views}</td>
                <td>{d.taps}</td>
                <td>{d.saves}</td>
                <td>{d.leads}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Shares
          title="Where visitors came from"
          counts={data.sources as Record<string, number>}
          labels={SOURCE_LABELS}
        />
        <Shares title="Devices" counts={data.devices} />
      </div>
    </div>
  );
}

/** Messages, meeting requests and visit counts of the member's card. */
export default function CardInboxPage() {
  const stats = useApi(() => api.get<CardStats>('/v1/cards/me/stats'), []);
  const daily = useApi(() => api.get<CardDailyStats>('/v1/cards/me/stats/daily'), []);
  const leads = useApi(() => api.get<{ items: CardLeadView[] }>('/v1/cards/me/leads'), []);
  const appointments = useApi(
    () => api.get<{ items: AppointmentView[] }>('/v1/cards/me/appointments'),
    [],
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function update(kind: 'leads' | 'appointments', id: string, status: string) {
    setBusy(id);
    setError(null);
    try {
      await api.patch(`/v1/cards/me/${kind}/${id}`, { status });
      await (kind === 'leads' ? leads.reload() : appointments.reload());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const noCard =
    stats.error?.status === 404 ||
    leads.error?.status === 404 ||
    appointments.error?.status === 404;
  if (noCard) {
    return (
      <>
        <PageHeader title="Card messages and bookings" />
        <EmptyState
          title="You do not have a digital card yet"
          action={
            <Button asChild>
              <Link href="/card">Create my card</Link>
            </Button>
          }
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Card messages and bookings"
        description="People who opened your digital card and got in touch."
        actions={
          <Button asChild variant="outline">
            <Link href="/card">Edit card</Link>
          </Button>
        }
      />
      {error ? (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      ) : null}

      <section aria-labelledby="stats-title" className="mb-8">
        <h2 id="stats-title" className="mb-3 font-semibold">
          Last 30 days
        </h2>
        {stats.error ? (
          <ErrorState error={stats.error} onRetry={() => void stats.reload()} />
        ) : !stats.data ? (
          <LoadingList rows={1} />
        ) : (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              ['Visitors', stats.data.uniqueVisitors30Days] as const,
              ...EVENT_LABELS.map(
                ([type, label]) => [label, stats.data!.last30Days[type] ?? 0] as const,
              ),
              ['Messages (all time)', stats.data.leads] as const,
              ['Meetings (all time)', stats.data.appointments] as const,
            ].map(([label, value]) => (
              <div
                key={label}
                className="rounded-[var(--radius-panel)] border border-line bg-surface p-3"
              >
                <dt className="text-sm text-muted">{label}</dt>
                <dd className="text-xl font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <section aria-labelledby="daily-title" className="mb-8">
        <h2 id="daily-title" className="mb-3 font-semibold">
          Day by day
        </h2>
        {daily.error ? (
          <ErrorState error={daily.error} onRetry={() => void daily.reload()} />
        ) : !daily.data ? (
          <LoadingList rows={1} />
        ) : (
          <DailyChart data={daily.data} />
        )}
      </section>

      <section aria-labelledby="appointments-title" className="mb-8">
        <h2 id="appointments-title" className="mb-3 font-semibold">
          Meeting requests
        </h2>
        {appointments.error ? (
          <ErrorState error={appointments.error} onRetry={() => void appointments.reload()} />
        ) : !appointments.data ? (
          <LoadingList rows={2} />
        ) : appointments.data.items.length === 0 ? (
          <EmptyState title="No meeting requests yet">
            Turn on bookings in your card to let visitors pick a time.
          </EmptyState>
        ) : (
          <ul className="space-y-3">
            {appointments.data.items.map((a) => (
              <li key={a.id}>
                <Panel>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">
                      {a.name} · {dateTime(a.startsAt)}
                    </p>
                    <Badge tone={APPOINTMENT_TONE[a.status]}>{a.status.toLowerCase()}</Badge>
                  </div>
                  <ReachLinks email={a.email} phone={a.phone} />
                  {a.note ? <p className="mt-2 whitespace-pre-line">{a.note}</p> : null}
                  {a.status === 'REQUESTED' || a.status === 'CONFIRMED' ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {a.status === 'REQUESTED' ? (
                        <>
                          <Button
                            size="sm"
                            disabled={busy === a.id}
                            onClick={() => void update('appointments', a.id, 'CONFIRMED')}
                          >
                            Confirm
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy === a.id}
                            onClick={() => void update('appointments', a.id, 'DECLINED')}
                          >
                            Decline
                          </Button>
                        </>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy === a.id}
                          onClick={() => void update('appointments', a.id, 'CANCELLED')}
                        >
                          Cancel meeting
                        </Button>
                      )}
                    </div>
                  ) : null}
                </Panel>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="leads-title">
        <h2 id="leads-title" className="mb-3 font-semibold">
          Messages
        </h2>
        {leads.error ? (
          <ErrorState error={leads.error} onRetry={() => void leads.reload()} />
        ) : !leads.data ? (
          <LoadingList rows={2} />
        ) : leads.data.items.length === 0 ? (
          <EmptyState title="No messages yet">
            Visitors can write to you from the form on your card.
          </EmptyState>
        ) : (
          <ul className="space-y-3">
            {leads.data.items.map((l) => (
              <li key={l.id}>
                <Panel>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">
                      {l.name} <span className="text-sm text-muted">· {dateTime(l.createdAt)}</span>
                    </p>
                    <Badge tone={LEAD_TONE[l.status]}>{l.status.toLowerCase()}</Badge>
                  </div>
                  <ReachLinks email={l.email} phone={l.phone} />
                  {l.message ? <p className="mt-2 whitespace-pre-line">{l.message}</p> : null}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {l.status !== 'CONTACTED' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy === l.id}
                        onClick={() => void update('leads', l.id, 'CONTACTED')}
                      >
                        Mark contacted
                      </Button>
                    ) : null}
                    {l.status !== 'CLOSED' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy === l.id}
                        onClick={() => void update('leads', l.id, 'CLOSED')}
                      >
                        Close
                      </Button>
                    ) : null}
                  </div>
                </Panel>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
