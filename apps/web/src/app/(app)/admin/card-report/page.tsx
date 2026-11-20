'use client';

import type { AdminCardReport } from '@rnp/shared';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { ErrorState, LoadingList } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { api } from '@/lib/api-client';
import { useApi } from '@/lib/use-api';

function Tiles({ items }: { items: Array<[string, number]> }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {items.map(([label, value]) => (
        <div
          key={label}
          className="rounded-[var(--radius-panel)] border border-line bg-surface p-3"
        >
          <dt className="text-sm text-muted">{label}</dt>
          <dd className="text-2xl font-semibold tabular-nums">{value.toLocaleString('en-IN')}</dd>
        </div>
      ))}
    </dl>
  );
}

function Report() {
  const report = useApi(() => api.get<AdminCardReport>('/v1/admin/cards/report'), []);
  if (report.error) return <ErrorState error={report.error} onRetry={() => void report.reload()} />;
  if (!report.data) return <LoadingList rows={4} />;
  const { totals, themes, topCards } = report.data;
  const maxCards = Math.max(1, ...themes.map((t) => t.usage.cards));
  return (
    <div className="space-y-8">
      <Tiles
        items={[
          ['Cards', totals.cards],
          ['Published', totals.published],
          ['Views (30 days)', totals.views30Days],
          ['Taps (30 days)', totals.taps30Days],
          ['Contacts saved (30 days)', totals.saves30Days],
          ['Leads (30 days)', totals.leads30Days],
          ['Active NFC cards', totals.nfcActive],
          ['Open card orders', totals.openOrders],
        ]}
      />
      <section aria-labelledby="themes-title">
        <h2 id="themes-title" className="mb-3 font-semibold">
          Theme usage
        </h2>
        <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-line bg-surface">
          <table className="w-full text-left text-[15px]">
            <thead className="border-b border-line text-sm text-muted">
              <tr>
                <th className="px-3 py-2 font-medium">Theme</th>
                <th className="w-1/3 px-3 py-2 font-medium">Cards</th>
                <th className="px-3 py-2 text-right font-medium">Published</th>
                <th className="px-3 py-2 text-right font-medium">Customised</th>
                <th className="px-3 py-2 text-right font-medium">My Themes</th>
              </tr>
            </thead>
            <tbody>
              {[...themes]
                .sort((a, b) => b.usage.cards - a.usage.cards)
                .map((t) => (
                  <tr key={t.key} className="border-b border-line last:border-0">
                    <td className="px-3 py-2">
                      {t.name} {t.tier === 'premium' ? <Badge tone="warning">Premium</Badge> : null}
                    </td>
                    <td className="px-3 py-2">
                      <span className="flex items-center gap-2">
                        <span
                          className="h-2 rounded-full bg-brand"
                          style={{
                            width: `${(t.usage.cards / maxCards) * 100}%`,
                            minWidth: t.usage.cards ? 4 : 0,
                          }}
                          aria-hidden="true"
                        />
                        <span className="tabular-nums">{t.usage.cards}</span>
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{t.usage.published}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{t.usage.customised}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{t.usage.myThemes}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>
      <section aria-labelledby="top-title">
        <h2 id="top-title" className="mb-3 font-semibold">
          Most viewed cards (30 days)
        </h2>
        {topCards.length === 0 ? (
          <p className="text-muted">No views yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-line bg-surface">
            <table className="w-full text-left text-[15px]">
              <thead className="border-b border-line text-sm text-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Card</th>
                  <th className="px-3 py-2 font-medium">Theme</th>
                  <th className="px-3 py-2 text-right font-medium">Views</th>
                  <th className="px-3 py-2 text-right font-medium">Taps</th>
                  <th className="px-3 py-2 text-right font-medium">Saves</th>
                  <th className="px-3 py-2 text-right font-medium">Leads</th>
                </tr>
              </thead>
              <tbody>
                {topCards.map((c) => (
                  <tr key={c.username} className="border-b border-line last:border-0">
                    <td className="px-3 py-2">
                      <a
                        className="underline"
                        href={`/u/${c.username}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {c.displayName ?? c.username}
                      </a>
                    </td>
                    <td className="px-3 py-2 text-muted">{c.themeKey}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{c.views}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{c.taps}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{c.saves}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{c.leads}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default function AdminCardReportPage() {
  return (
    <RequirePermission permission="cards.reports">
      <PageHeader
        title="Card report"
        description="Views, taps, saved contacts and leads across all digital cards, and which themes members use. Counts only; visitors are never identified."
      />
      <Report />
    </RequirePermission>
  );
}
