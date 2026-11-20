'use client';

import {
  REPORT_REASON_LABELS,
  type ModerationItemView,
  type ReportStatus,
  type ReportView,
} from '@rnp/shared';
import Link from 'next/link';
import { useState } from 'react';
import { PersonLine } from '@/components/network-bits';
import { PageHeader } from '@/components/page-header';
import { Pagination } from '@/components/pagination';
import { RequirePermission } from '@/components/require-permission';
import { EmptyState, ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';
import { formatDate } from '@/lib/network';
import type { Paginated } from '@/lib/types';
import { errorMessage, useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

/** The reported or reviewed content. Shows nothing beyond what members already see. */
function ContentBox({ item }: { item: ModerationItemView }) {
  return (
    <div className="rounded-[var(--radius-control)] bg-accent px-3 py-2">
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <Badge>{item.typeLabel}</Badge>
        {item.owner ? (
          <span>
            by <PersonLine person={item.owner} />
          </span>
        ) : null}
        {!item.visible ? <Badge tone="neutral">Taken down</Badge> : null}
      </p>
      <p className="mt-1 font-medium">{item.title}</p>
      {item.text ? <p className="mt-1 whitespace-pre-line text-[15px]">{item.text}</p> : null}
      {item.href && item.visible ? (
        <Link className="mt-1 inline-block text-sm text-brand underline" href={item.href}>
          Where it appears
        </Link>
      ) : null}
    </div>
  );
}

function ReportCard({ report, onDone }: { report: ReportView; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [penalize, setPenalize] = useState(report.reason === 'SPAM');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function resolve(outcome: 'UPHELD' | 'DISMISSED', takeDown: boolean) {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/v1/admin/reports/${report.id}/resolve`, {
        outcome,
        takeDown,
        penalize: outcome === 'UPHELD' && penalize,
        note: note.trim() || undefined,
      });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-[15px]">
          <span className="font-medium">{REPORT_REASON_LABELS[report.reason]}</span>
          <span className="text-muted">
            {' '}
            · reported by <PersonLine person={report.reporter} /> on {formatDate(report.createdAt)}
          </span>
        </p>
        {report.openReportsOnTarget > 1 ? (
          <Badge tone="warning">{report.openReportsOnTarget} reports</Badge>
        ) : null}
      </div>
      {report.details ? (
        <p className="mt-1 text-[15px] text-muted">&ldquo;{report.details}&rdquo;</p>
      ) : null}
      <div className="mt-3">
        {report.target ? (
          <ContentBox item={report.target} />
        ) : (
          <p className="text-sm text-muted">The content no longer exists.</p>
        )}
      </div>
      {report.status === 'OPEN' ? (
        <div className="mt-3 space-y-2">
          <label className="block text-sm">
            <span className="font-medium">Note for the audit log (optional)</span>
            <input
              className="mt-1 block w-full rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2 text-[15px]"
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          {report.target?.owner ? (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={penalize}
                onChange={(e) => setPenalize(e.target.checked)}
              />
              Apply the spam penalty to {report.target.owner.name} if upheld
            </label>
          ) : null}
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => void resolve('UPHELD', true)}>
              Uphold and take down
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void resolve('UPHELD', false)}
            >
              Uphold, keep content
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => void resolve('DISMISSED', false)}
            >
              Dismiss
            </Button>
          </div>
          <p className="text-xs text-muted">
            Taking down a member blocks their account. The decision applies to every open report
            about the same content.
          </p>
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted">
          {report.status === 'UPHELD' ? 'Upheld' : 'Dismissed'}
          {report.resolvedAt ? ` on ${formatDate(report.resolvedAt)}` : ''}
          {report.resolutionNote ? `: ${report.resolutionNote}` : ''}
        </p>
      )}
    </Panel>
  );
}

function Reports() {
  const [status, setStatus] = useState<ReportStatus>('OPEN');
  const [page, setPage] = useState(1);
  const { data, error, reload } = useApi(
    () => api.get<Paginated<ReportView>>('/v1/admin/reports', { status, page, pageSize: 20 }),
    [status, page],
  );
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Show reports">
        {(['OPEN', 'UPHELD', 'DISMISSED'] as const).map((s) => (
          <Button
            key={s}
            size="sm"
            variant={status === s ? 'default' : 'outline'}
            aria-pressed={status === s}
            onClick={() => {
              setStatus(s);
              setPage(1);
            }}
          >
            {s === 'OPEN' ? 'Open' : s === 'UPHELD' ? 'Upheld' : 'Dismissed'}
          </Button>
        ))}
      </div>
      {error ? (
        <ErrorState error={error} onRetry={() => void reload()} />
      ) : !data ? (
        <LoadingList rows={3} />
      ) : data.items.length === 0 ? (
        <EmptyState title={status === 'OPEN' ? 'No open reports' : 'Nothing here'} />
      ) : (
        <ul className="space-y-3">
          {data.items.map((report) => (
            <li key={report.id}>
              <ReportCard report={report} onDone={() => void reload()} />
            </li>
          ))}
        </ul>
      )}
      {data ? (
        <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
      ) : null}
    </>
  );
}

function RecentQueue({ type }: { type: string }) {
  const { data, error, reload } = useApi(
    () => api.get<{ items: ModerationItemView[] }>(`/v1/admin/moderation/${type}/recent`),
    [type],
  );
  const [actionError, setActionError] = useState<string | null>(null);

  async function takeDown(item: ModerationItemView) {
    const reason = window.prompt(`Why take down this ${item.typeLabel.toLowerCase()}?`);
    if (!reason || reason.trim().length < 3) return;
    setActionError(null);
    try {
      await api.post(`/v1/admin/moderation/${type}/${item.id}/take-down`, {
        reason: reason.trim(),
      });
      await reload();
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }

  if (error) return <ErrorState error={error} onRetry={() => void reload()} />;
  if (!data) return <LoadingList rows={3} />;
  if (data.items.length === 0) return <EmptyState title="Nothing to review" />;
  return (
    <>
      {actionError ? (
        <Alert tone="danger" className="mb-3">
          {actionError}
        </Alert>
      ) : null}
      <ul className="space-y-3">
        {data.items.map((item) => (
          <li key={item.id} className="space-y-2">
            <ContentBox item={item} />
            {item.visible ? (
              <Button size="sm" variant="outline" onClick={() => void takeDown(item)}>
                Take down
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}

const QUEUES = [
  { key: 'reports', label: 'Reports' },
  { key: 'ASK', label: 'Public asks' },
  { key: 'TESTIMONIAL', label: 'Testimonials' },
  { key: 'BROWSE_LISTING', label: 'Browse listings' },
] as const;

function Moderation() {
  const [tab, setTab] = useState<(typeof QUEUES)[number]['key']>('reports');
  return (
    <>
      <PageHeader
        title="Moderation"
        description="Reports from members, and the newest public content to review. Moderators see only what members see; the contact details of connections are never shown."
      />
      <div
        role="tablist"
        aria-label="Moderation"
        className="mb-5 flex flex-wrap gap-1 border-b border-line"
      >
        {QUEUES.map((q) => (
          <button
            key={q.key}
            type="button"
            role="tab"
            aria-selected={tab === q.key}
            onClick={() => setTab(q.key)}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-[15px]',
              tab === q.key
                ? 'border-brand font-medium text-brand'
                : 'border-transparent text-muted hover:text-ink',
            )}
          >
            {q.label}
          </button>
        ))}
      </div>
      <div role="tabpanel">{tab === 'reports' ? <Reports /> : <RecentQueue type={tab} />}</div>
    </>
  );
}

export default function ModerationPage() {
  return (
    <RequirePermission permission="admin.moderate">
      <Moderation />
    </RequirePermission>
  );
}
