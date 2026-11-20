'use client';

import type { LookupKind, MasterLookups } from '@rnp/shared';
import { Pencil, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api-client';
import { forgetLookups } from '@/lib/lookups';
import { errorMessage, useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

type Entry = { id: string; name: string; extra?: string };

const LISTS: Array<{
  kind: LookupKind;
  label: string;
  entries: (l: MasterLookups) => Entry[];
}> = [
  {
    kind: 'categories',
    label: 'Business categories',
    entries: (l) => l.businessCategories,
  },
  { kind: 'industries', label: 'Industries', entries: (l) => l.industries },
  { kind: 'departments', label: 'Departments', entries: (l) => l.departments },
  {
    kind: 'seniority-levels',
    label: 'Seniority levels',
    entries: (l) =>
      [...l.seniorityLevels]
        .sort((a, b) => a.rank - b.rank)
        .map((s) => ({ id: s.id, name: s.name, extra: `rank ${s.rank}` })),
  },
  {
    kind: 'cities',
    label: 'Cities',
    entries: (l) => l.cities.map((c) => ({ id: c.id, name: c.name, extra: c.state })),
  },
];

function ListEditor({
  kind,
  label,
  entries,
  onChanged,
}: {
  kind: LookupKind;
  label: string;
  entries: Entry[];
  onChanged: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [extra, setExtra] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      forgetLookups();
      await onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function add(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      await api.post(`/v1/admin/master/lookups/${kind}`, {
        name: name.trim(),
        ...(kind === 'cities' ? { state: extra.trim() } : {}),
        ...(kind === 'seniority-levels' ? { rank: Number(extra) } : {}),
      });
      setName('');
      setExtra('');
    });
  }

  const needsExtra = kind === 'cities' || kind === 'seniority-levels';
  return (
    <Panel>
      <ul className="mb-4 divide-y divide-line">
        {entries.map((e) => (
          <li key={e.id} className="flex items-center justify-between gap-2 py-1.5">
            <span>
              {e.name}
              {e.extra ? <span className="text-sm text-muted"> · {e.extra}</span> : null}
            </span>
            <span className="flex gap-1">
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Rename ${e.name}`}
                disabled={busy}
                onClick={() => {
                  const next = window.prompt(`Rename "${e.name}" to`, e.name);
                  if (next && next.trim() && next.trim() !== e.name) {
                    void run(() =>
                      api.patch(`/v1/admin/master/lookups/${kind}/${e.id}`, { name: next.trim() }),
                    );
                  }
                }}
              >
                <Pencil aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Remove ${e.name}`}
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      `Remove "${e.name}" from the choices? Members who already use it keep it.`,
                    )
                  ) {
                    void run(() => api.delete(`/v1/admin/master/lookups/${kind}/${e.id}`));
                  }
                }}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </span>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <Input
          aria-label={`New ${label.toLowerCase()} entry`}
          placeholder="Name"
          className="max-w-xs"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        {needsExtra ? (
          <Input
            aria-label={kind === 'cities' ? 'State' : 'Rank (higher is more senior)'}
            placeholder={kind === 'cities' ? 'State' : 'Rank, e.g. 55'}
            className="max-w-[10rem]"
            type={kind === 'cities' ? 'text' : 'number'}
            value={extra}
            onChange={(e) => setExtra(e.target.value)}
          />
        ) : null}
        <Button
          type="submit"
          variant="outline"
          disabled={busy || name.trim().length < 2 || (needsExtra && !extra.trim())}
        >
          Add
        </Button>
      </form>
      {error ? (
        <Alert tone="danger" className="mt-3">
          {error}
        </Alert>
      ) : null}
    </Panel>
  );
}

function Lists() {
  const { data, error, reload } = useApi(
    () => api.get<MasterLookups>('/v1/master/lookups', undefined, { auth: false }),
    [],
  );
  const [tab, setTab] = useState<LookupKind>('categories');
  const current = LISTS.find((l) => l.kind === tab)!;
  return (
    <>
      <PageHeader
        title="Lists"
        description="The choices members pick from. Removing an entry hides it from new choices; profiles, connections and asks that already use it keep it."
      />
      <div
        role="tablist"
        aria-label="Lists"
        className="mb-5 flex flex-wrap gap-1 border-b border-line"
      >
        {LISTS.map((l) => (
          <button
            key={l.kind}
            type="button"
            role="tab"
            aria-selected={tab === l.kind}
            onClick={() => setTab(l.kind)}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-[15px]',
              tab === l.kind
                ? 'border-brand font-medium text-brand'
                : 'border-transparent text-muted hover:text-ink',
            )}
          >
            {l.label}
          </button>
        ))}
      </div>
      {error ? (
        <ErrorState error={error} onRetry={() => void reload()} />
      ) : !data ? (
        <LoadingList rows={3} />
      ) : (
        <div role="tabpanel" className="max-w-2xl">
          <ListEditor
            key={current.kind}
            kind={current.kind}
            label={current.label}
            entries={current.entries(data)}
            onChanged={reload}
          />
        </div>
      )}
    </>
  );
}

export default function AdminListsPage() {
  return (
    <RequirePermission permission="masterdata.manage">
      <Lists />
    </RequirePermission>
  );
}
