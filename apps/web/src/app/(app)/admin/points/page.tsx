'use client';

import { POINT_RULE_LABELS, type MemberSearchResult, type PointsEntryView } from '@rnp/shared';
import { useState, type FormEvent } from 'react';
import { PageHeader } from '@/components/page-header';
import { Pagination } from '@/components/pagination';
import { RequirePermission } from '@/components/require-permission';
import { ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableHead, TableRow, Td, Th } from '@/components/ui/table';
import { api } from '@/lib/api-client';
import { formatDate } from '@/lib/network';
import type { Paginated } from '@/lib/types';
import { errorMessage, useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

type AdminEntry = PointsEntryView & { userId: string; member: string };

function AdjustForm({ onDone }: { onDone: () => void }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<MemberSearchResult['items']>([]);
  const [userId, setUserId] = useState('');
  const [rule, setRule] = useState<'ADMIN_ADJUSTMENT' | 'SPAM_REPORT_UPHELD'>('ADMIN_ADJUSTMENT');
  const [points, setPoints] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  async function search(event: FormEvent) {
    event.preventDefault();
    if (q.trim().length < 2) return;
    const res = await api.get<MemberSearchResult>('/v1/people', { q: q.trim(), pageSize: 10 });
    setFound(res.items);
    setUserId(res.items[0]?.userId ?? '');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const result = await api.post<{ points: number }>('/v1/admin/points/adjust', {
        userId,
        rule,
        ...(rule === 'ADMIN_ADJUSTMENT' ? { points: Number(points) } : {}),
        note: note.trim(),
      });
      setMessage({ tone: 'success', text: `Saved. The member now has ${result.points} points.` });
      setPoints('');
      setNote('');
      onDone();
    } catch (err) {
      setMessage({ tone: 'danger', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <h2 className="mb-3 font-semibold">Adjust points</h2>
      <form onSubmit={search} className="mb-3 flex flex-wrap items-end gap-2">
        <div className="space-y-1.5">
          <Label htmlFor="adjust-q">Find the member</Label>
          <Input
            id="adjust-q"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Name"
          />
        </div>
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>
      {found.length > 0 ? (
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="adjust-member">Member</Label>
            <Select id="adjust-member" value={userId} onChange={(e) => setUserId(e.target.value)}>
              {found.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name} ({m.points} points){m.companyName ? `, ${m.companyName}` : ''}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="adjust-rule">Reason</Label>
            <Select
              id="adjust-rule"
              value={rule}
              onChange={(e) => setRule(e.target.value as typeof rule)}
            >
              <option value="ADMIN_ADJUSTMENT">Correction (enter points)</option>
              <option value="SPAM_REPORT_UPHELD">Spam report upheld (configured penalty)</option>
            </Select>
          </div>
          {rule === 'ADMIN_ADJUSTMENT' ? (
            <div className="space-y-1.5">
              <Label htmlFor="adjust-points">Points (negative removes)</Label>
              <Input
                id="adjust-points"
                type="number"
                inputMode="numeric"
                value={points}
                onChange={(e) => setPoints(e.target.value)}
              />
            </div>
          ) : null}
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="adjust-note">Note (recorded in the audit log)</Label>
            <Input
              id="adjust-note"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <Button
              type="submit"
              disabled={
                busy ||
                !userId ||
                note.trim().length < 3 ||
                (rule === 'ADMIN_ADJUSTMENT' && (points === '' || Number(points) === 0))
              }
            >
              Save
            </Button>
          </div>
        </form>
      ) : null}
      {message ? (
        <Alert tone={message.tone} className="mt-3">
          {message.text}
        </Alert>
      ) : null}
    </Panel>
  );
}

function PointsAdmin() {
  const [page, setPage] = useState(1);
  const { data, error, reload } = useApi(
    () => api.get<Paginated<AdminEntry>>('/v1/admin/points/entries', { page, pageSize: 30 }),
    [page],
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [rebuilt, setRebuilt] = useState<string | null>(null);

  async function reverse(entry: AdminEntry) {
    const note = window.prompt(`Why reverse ${entry.points} points for ${entry.member}?`);
    if (!note || note.trim().length < 3) return;
    setActionError(null);
    try {
      await api.post(`/v1/admin/points/entries/${entry.id}/reverse`, { note: note.trim() });
      await reload();
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }

  async function rebuild() {
    setActionError(null);
    try {
      const res = await api.post<{ added: number }>('/v1/admin/points/rebuild');
      setRebuilt(`${res.added} missing entries added.`);
      await reload();
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }

  return (
    <>
      <PageHeader
        title="Points"
        description="The ledger never changes: corrections and reversals are new entries, and every change is in the audit log. Point values, the monthly cap and level thresholds are in Settings."
        actions={
          <Button variant="outline" onClick={() => void rebuild()}>
            Rebuild from introductions
          </Button>
        }
      />
      {rebuilt ? (
        <Alert tone="success" className="mb-4">
          {rebuilt}
        </Alert>
      ) : null}
      {actionError ? (
        <Alert tone="danger" className="mb-4">
          {actionError}
        </Alert>
      ) : null}
      <div className="space-y-6">
        <AdjustForm onDone={() => void reload()} />
        <section aria-labelledby="entries-title">
          <h2 id="entries-title" className="mb-3 font-semibold">
            Recent entries
          </h2>
          {error ? (
            <ErrorState error={error} onRetry={() => void reload()} />
          ) : !data ? (
            <LoadingList rows={3} />
          ) : (
            <>
              <Table>
                <TableHead>
                  <TableRow>
                    <Th>Date</Th>
                    <Th>Member</Th>
                    <Th>For</Th>
                    <Th className="text-right">Points</Th>
                    <Th />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {data.items.map((entry) => (
                    <TableRow key={entry.id}>
                      <Td className="whitespace-nowrap">{formatDate(entry.createdAt)}</Td>
                      <Td>{entry.member}</Td>
                      <Td>
                        <span className={cn(entry.reversed && 'line-through')}>
                          {POINT_RULE_LABELS[entry.rule]}
                        </span>
                        {entry.note ? (
                          <span className="block text-sm text-muted">{entry.note}</span>
                        ) : null}
                      </Td>
                      <Td className="text-right font-medium">{entry.points}</Td>
                      <Td className="text-right">
                        {!entry.reversed && entry.rule !== 'REVERSAL' && entry.points !== 0 ? (
                          <Button variant="ghost" size="sm" onClick={() => void reverse(entry)}>
                            Reverse
                          </Button>
                        ) : null}
                      </Td>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Pagination
                page={data.page}
                pageSize={data.pageSize}
                total={data.total}
                onPage={setPage}
              />
            </>
          )}
        </section>
      </div>
    </>
  );
}

export default function AdminPointsPage() {
  return (
    <RequirePermission permission="points.manage">
      <PointsAdmin />
    </RequirePermission>
  );
}
