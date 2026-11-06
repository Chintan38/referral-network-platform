'use client';

import {
  DEFAULT_URGENCY,
  type AskView,
  type AskVisibility,
  type LookupItem,
  type MemberCard,
  type NetworkSummary,
  type Urgency,
} from '@rnp/shared';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { CompanyPicker } from '@/components/company-picker';
import {
  CategorySelect,
  CitySelect,
  DepartmentSelect,
  LevelSelect,
} from '@/components/network-bits';
import { PageHeader } from '@/components/page-header';
import { MemberCardView, UrgencyPicker } from '@/components/people-bits';
import { ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api-client';
import { useLookups } from '@/lib/lookups';
import { errorMessage, useApi } from '@/lib/use-api';

/** Members who list the ask's category, suggested as the asker fills in the form. */
function Suggestions({ categoryId, cityId }: { categoryId: string; cityId: string }) {
  const { lookups } = useLookups();
  const { data, error } = useApi(
    () =>
      api.get<{ items: MemberCard[] }>('/v1/people/suggestions', {
        categoryId,
        cityId,
        limit: 6,
      }),
    [categoryId, cityId],
  );
  const category = lookups?.businessCategories.find((c) => c.id === categoryId)?.name;
  return (
    <Panel>
      <h2 className="font-semibold">Suggested members</h2>
      <p className="mt-1 text-sm text-muted">
        Members who work with {category ?? 'this category'}
        {cityId ? ', from your chosen city first' : ''}. Open a profile to connect with them
        directly.
      </p>
      <div className="mt-3">
        {error ? (
          <p className="text-sm text-muted">Suggestions are not available right now.</p>
        ) : !data ? (
          <LoadingList rows={2} />
        ) : data.items.length === 0 ? (
          <p className="text-[15px] text-muted">
            No member lists this category yet. Your ask still reaches members who know someone
            there.
          </p>
        ) : (
          <ul className="space-y-2">
            {data.items.map((member) => (
              <li key={member.userId}>
                <MemberCardView
                  member={member}
                  action={
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/people/${member.userId}`} target="_blank">
                        View profile
                      </Link>
                    </Button>
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

function NewAskForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { lookups } = useLookups();
  const summary = useApi(() => api.get<NetworkSummary>('/v1/network/summary'), []);
  const [categoryId, setCategoryId] = useState(params.get('categoryId') ?? '');
  const [company, setCompany] = useState<LookupItem | null>(null);
  const [cityId, setCityId] = useState(params.get('cityId') ?? '');
  const [departmentId, setDepartmentId] = useState('');
  const [levelId, setLevelId] = useState('');
  const [purpose, setPurpose] = useState('');
  const [urgency, setUrgency] = useState<Urgency>(DEFAULT_URGENCY);
  const [visibility, setVisibility] = useState<AskVisibility>('NETWORK');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready = (company || categoryId) && purpose.trim().length >= 10;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      const ask = await api.post<AskView>('/v1/asks', {
        companyId: company?.id,
        categoryId: categoryId || undefined,
        cityId: cityId || undefined,
        departmentId: departmentId || undefined,
        minSeniorityLevelId: levelId || undefined,
        purpose: purpose.trim(),
        urgency,
        visibility,
      });
      router.push(`/my-asks/${ask.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  if (summary.error)
    return <ErrorState error={summary.error} onRetry={() => void summary.reload()} />;
  if (!summary.data) return <LoadingList rows={2} />;

  if (!summary.data.canAsk) {
    const missing = summary.data.minConnectionsToAsk - summary.data.connections;
    return (
      <>
        <PageHeader title="Post an ask" />
        <Alert tone="info" className="max-w-2xl">
          <p className="font-semibold">Give first, then ask.</p>
          <p className="mt-1">
            Add {missing} more {missing === 1 ? 'connection' : 'connections'} (you have{' '}
            {summary.data.connections} of {summary.data.minConnectionsToAsk}). Your connections help
            other members; in return they help you.
          </p>
          <Button asChild className="mt-3">
            <Link href="/connections/new">Add a connection</Link>
          </Button>
        </Alert>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Post an ask"
        description="Free for every member. Members who know someone matching your ask are asked privately and earn points for helping. You see who they are only when one accepts."
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,42rem)_1fr]">
        <form onSubmit={submit} className="space-y-5">
          <fieldset className="space-y-4">
            <legend className="font-semibold">Who do you need to reach?</legend>
            <p className="text-sm text-muted">Choose a business category, a company, or both.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="category">Business category</Label>
                <CategorySelect
                  id="category"
                  lookups={lookups}
                  anyLabel="Any category"
                  value={categoryId}
                  onChange={(event) => setCategoryId(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="city">City</Label>
                <CitySelect
                  id="city"
                  lookups={lookups}
                  anyLabel="Any city"
                  value={cityId}
                  onChange={(event) => setCityId(event.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="company">Company (optional when you chose a category)</Label>
              <CompanyPicker id="company" value={company} onChange={setCompany} allowCreate />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="department">Department</Label>
                <DepartmentSelect
                  id="department"
                  lookups={lookups}
                  anyLabel="Any department"
                  value={departmentId}
                  onChange={(event) => setDepartmentId(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="level">Minimum level</Label>
                <LevelSelect
                  id="level"
                  lookups={lookups}
                  anyLabel="Any level"
                  value={levelId}
                  onChange={(event) => setLevelId(event.target.value)}
                />
              </div>
            </div>
          </fieldset>
          <div className="space-y-2">
            <Label htmlFor="purpose">Why do you need the introduction?</Label>
            <Textarea
              id="purpose"
              required
              minLength={10}
              maxLength={1000}
              value={purpose}
              onChange={(event) => setPurpose(event.target.value)}
              placeholder="We supply medical shelving and want to meet pharmacy owners in Vadodara."
              aria-describedby="purpose-help"
            />
            <p id="purpose-help" className="text-sm text-muted">
              Members read this before deciding to help. At least 10 characters.
            </p>
          </div>
          <UrgencyPicker value={urgency} onChange={setUrgency} />
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Who can see this ask?</legend>
            <label className="flex items-start gap-2 text-[15px]">
              <input
                type="radio"
                name="visibility"
                className="mt-1"
                checked={visibility === 'NETWORK'}
                onChange={() => setVisibility('NETWORK')}
              />
              <span>
                Only matched members <span className="text-muted">(recommended)</span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-[15px]">
              <input
                type="radio"
                name="visibility"
                className="mt-1"
                checked={visibility === 'PUBLIC'}
                onChange={() => setVisibility('PUBLIC')}
              />
              <span>
                Also list it in the public ask search{' '}
                <span className="text-muted">(your name is shown to signed-in members only)</span>
              </span>
            </label>
          </fieldset>
          {!company && !categoryId ? (
            <p className="text-sm text-muted">Choose a business category or a company to post.</p>
          ) : null}
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <Button type="submit" size="lg" disabled={!ready || busy}>
            {busy ? 'Posting…' : 'Post ask'}
          </Button>
        </form>
        <aside aria-label="Suggested members">
          {categoryId ? (
            <Suggestions categoryId={categoryId} cityId={cityId} />
          ) : (
            <Panel>
              <h2 className="font-semibold">Suggested members</h2>
              <p className="mt-1 text-sm text-muted">
                Choose a business category to see members who work with it.
              </p>
            </Panel>
          )}
        </aside>
      </div>
    </>
  );
}

export default function NewAskPage() {
  return (
    <Suspense fallback={<LoadingList rows={2} />}>
      <NewAskForm />
    </Suspense>
  );
}
