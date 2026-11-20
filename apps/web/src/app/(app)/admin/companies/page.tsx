'use client';

import type { CompanyAdminView, LookupItem } from '@rnp/shared';
import { BadgeCheck, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { CompanyPicker } from '@/components/company-picker';
import { CitySelect } from '@/components/network-bits';
import { PageHeader } from '@/components/page-header';
import { Pagination } from '@/components/pagination';
import { RequirePermission } from '@/components/require-permission';
import { EmptyState, ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { api } from '@/lib/api-client';
import { useLookups } from '@/lib/lookups';
import type { Paginated } from '@/lib/types';
import { errorMessage, useApi } from '@/lib/use-api';

/** Edit, verify, add or remove spellings, and merge a duplicate into another company. */
function CompanyEditor({
  company,
  onChanged,
}: {
  company: CompanyAdminView;
  onChanged: () => void;
}) {
  const { lookups } = useLookups();
  const [name, setName] = useState(company.name);
  const [industryId, setIndustryId] = useState(company.industry?.id ?? '');
  const [cityId, setCityId] = useState(company.city?.id ?? '');
  const [website, setWebsite] = useState(company.website ?? '');
  const [alias, setAlias] = useState('');
  const [mergeInto, setMergeInto] = useState<LookupItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      setMessage({ tone: 'success', text: done });
      onChanged();
    } catch (err) {
      setMessage({ tone: 'danger', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(
      () =>
        api.patch(`/v1/admin/master/companies/${company.id}`, {
          name: name.trim(),
          industryId: industryId || null,
          cityId: cityId || null,
          website: website.trim() || null,
        }),
      'Saved.',
    );
  };

  return (
    <div className="mt-4 space-y-4 border-t border-line pt-4">
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`name-${company.id}`}>Name</Label>
          <Input id={`name-${company.id}`} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`web-${company.id}`}>Website</Label>
          <Input
            id={`web-${company.id}`}
            type="url"
            placeholder="https://"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`industry-${company.id}`}>Industry</Label>
          <Select
            id={`industry-${company.id}`}
            value={industryId}
            onChange={(e) => setIndustryId(e.target.value)}
          >
            <option value="">Not set</option>
            {lookups?.industries.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`city-${company.id}`}>Head office city</Label>
          <CitySelect
            id={`city-${company.id}`}
            lookups={lookups}
            value={cityId}
            onChange={(e) => setCityId(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" disabled={busy}>
            Save
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() =>
              void run(
                () =>
                  api.patch(`/v1/admin/master/companies/${company.id}`, {
                    isVerified: !company.isVerified,
                  }),
                company.isVerified ? 'No longer verified.' : 'Verified.',
              )
            }
          >
            {company.isVerified ? 'Remove verification' : 'Mark as verified'}
          </Button>
        </div>
      </form>

      <div>
        <h3 className="text-sm font-medium">Spellings members search for</h3>
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {company.aliases.map((a) => (
            <li
              key={a.id}
              className="inline-flex items-center gap-1 rounded-full border border-line px-2.5 py-0.5 text-sm"
            >
              {a.alias}
              {company.aliases.length > 1 ? (
                <button
                  type="button"
                  aria-label={`Remove ${a.alias}`}
                  className="text-muted hover:text-danger"
                  onClick={() =>
                    void run(
                      () => api.delete(`/v1/admin/master/companies/${company.id}/aliases/${a.id}`),
                      `Removed "${a.alias}".`,
                    )
                  }
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
        <form
          className="mt-2 flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(
              () =>
                api.post(`/v1/admin/master/companies/${company.id}/aliases`, {
                  alias: alias.trim(),
                }),
              `Added "${alias.trim()}".`,
            ).then(() => setAlias(''));
          }}
        >
          <Input
            aria-label="New spelling"
            placeholder="Another spelling, for example L and T"
            className="max-w-xs"
            value={alias}
            onChange={(e) => setAlias(e.target.value)}
          />
          <Button type="submit" variant="outline" disabled={busy || !alias.trim()}>
            Add spelling
          </Button>
        </form>
      </div>

      <div>
        <h3 className="text-sm font-medium">Merge this duplicate into another company</h3>
        <p className="mt-1 text-sm text-muted">
          Its spellings and members move to the other company and it disappears from search.
          Connections and asks keep working.
        </p>
        <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_auto]">
          <CompanyPicker id={`merge-${company.id}`} value={mergeInto} onChange={setMergeInto} />
          <Button
            variant="destructive"
            disabled={busy || !mergeInto || mergeInto.id === company.id}
            onClick={() => {
              if (!mergeInto) return;
              if (
                !window.confirm(
                  `Merge ${company.name} into ${mergeInto.name}? This cannot be undone.`,
                )
              )
                return;
              void run(
                () =>
                  api.post(`/v1/admin/master/companies/${company.id}/merge`, {
                    intoId: mergeInto.id,
                  }),
                `Merged into ${mergeInto.name}.`,
              );
            }}
          >
            Merge
          </Button>
        </div>
      </div>
      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
    </div>
  );
}

function Companies() {
  const [draft, setDraft] = useState('');
  const [q, setQ] = useState('');
  const [unverified, setUnverified] = useState(false);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const { data, error, reload } = useApi(
    () =>
      api.get<Paginated<CompanyAdminView>>('/v1/admin/master/companies', {
        q,
        unverified: unverified || undefined,
        page,
        pageSize: 20,
      }),
    [q, unverified, page],
  );

  return (
    <>
      <PageHeader
        title="Companies"
        description="The master list members choose from. Verify companies, fix names, add spellings like L&T, and merge duplicates."
      />
      <form
        role="search"
        className="mb-4 flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(draft.trim());
          setPage(1);
        }}
      >
        <Input
          aria-label="Search companies"
          placeholder="Name or spelling"
          className="max-w-xs"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <Button type="submit" variant="outline">
          Search
        </Button>
        <label className="ml-2 flex items-center gap-2 text-[15px]">
          <input
            type="checkbox"
            checked={unverified}
            onChange={(e) => {
              setUnverified(e.target.checked);
              setPage(1);
            }}
          />
          Only not verified (added by members)
        </label>
      </form>
      {error ? (
        <ErrorState error={error} onRetry={() => void reload()} />
      ) : !data ? (
        <LoadingList rows={4} />
      ) : data.items.length === 0 ? (
        <EmptyState title="No companies found" />
      ) : (
        <ul className="space-y-3">
          {data.items.map((c) => (
            <li key={c.id}>
              <Panel>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 font-medium">
                      {c.isVerified ? (
                        <BadgeCheck className="size-4 text-success" aria-label="Verified" />
                      ) : null}
                      {c.name}
                    </p>
                    <p className="text-sm text-muted">
                      {[c.industry?.name, c.city?.name, `${c.members} members`]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <span className="flex items-center gap-2">
                    {!c.isVerified ? <Badge tone="warning">Not verified</Badge> : null}
                    <Button
                      size="sm"
                      variant="outline"
                      aria-expanded={open === c.id}
                      onClick={() => setOpen(open === c.id ? null : c.id)}
                    >
                      {open === c.id ? 'Close' : 'Edit'}
                    </Button>
                  </span>
                </div>
                {open === c.id ? (
                  <CompanyEditor company={c} onChanged={() => void reload()} />
                ) : null}
              </Panel>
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

export default function AdminCompaniesPage() {
  return (
    <RequirePermission permission="masterdata.manage">
      <Companies />
    </RequirePermission>
  );
}
