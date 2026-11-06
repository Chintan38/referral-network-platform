'use client';

import type { MagicAskResult, MatchStrength } from '@rnp/shared';
import { Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Alert } from './ui/alert';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import { savePendingClaim } from '@/lib/magic-claim';
import { describeTarget } from '@/lib/network';
import { errorMessage } from '@/lib/use-api';

const STRENGTH: Record<MatchStrength, string> = {
  none: '',
  fair: 'Fair match',
  good: 'Good match',
  strong: 'Strong match',
};

const EXAMPLES = ['Purchase manager at L&T', 'HR head at TCS', 'Finance director at Infosys'];

/**
 * One search bar: "Purchase manager or above at L&T". Shows only how many members can help.
 * The search is kept and becomes an ask after the visitor signs in.
 */
export function MagicAskBox() {
  const router = useRouter();
  const { status } = useAuth();
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MagicAskResult | null>(null);

  async function search(event: FormEvent) {
    event.preventDefault();
    if (query.trim().length < 2 || busy) return;
    setBusy(true);
    setError(null);
    try {
      // Signed-in members send their token so their own connections are not counted.
      const res = await api.post<MagicAskResult>(
        '/v1/public/magic-ask',
        { query },
        { auth: status === 'authenticated' },
      );
      setResult(res);
      if (res.claimToken && res.claimExpiresAt) {
        savePendingClaim({
          token: res.claimToken,
          query: res.query,
          expiresAt: res.claimExpiresAt,
        });
      }
    } catch (err) {
      setError(errorMessage(err));
      setResult(null);
    } finally {
      setBusy(false);
    }
  }

  const signedIn = status === 'authenticated';
  const next = signedIn ? '/my-asks/claim' : `/login?next=${encodeURIComponent('/my-asks/claim')}`;

  return (
    <div>
      <form onSubmit={search} role="search" className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="magic-ask" className="sr-only">
          Who do you need to reach?
        </label>
        <Input
          id="magic-ask"
          className="h-14 text-lg sm:flex-1"
          placeholder="Purchase manager or above at L&T"
          value={query}
          maxLength={200}
          onChange={(event) => setQuery(event.target.value)}
        />
        <Button type="submit" size="lg" className="h-14" disabled={busy || query.trim().length < 2}>
          <Search aria-hidden="true" /> {busy ? 'Searching…' : 'Find who can help'}
        </Button>
      </form>
      <p className="mt-2 text-sm text-muted">
        Try:{' '}
        {EXAMPLES.map((example, index) => (
          <span key={example}>
            <button
              type="button"
              className="underline underline-offset-4 hover:text-ink"
              onClick={() => setQuery(example)}
            >
              {example}
            </button>
            {index < EXAMPLES.length - 1 ? ', ' : ''}
          </span>
        ))}
      </p>

      <div aria-live="polite" className="mt-5">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {result && !result.parsed ? (
          <Alert tone="warning">
            We could not find that company in our list. Check the spelling or type the company name
            the way it is usually written, for example “Larsen &amp; Toubro”.
          </Alert>
        ) : null}
        {result?.parsed && result.matchCount > 0 ? (
          <div className="rounded-[var(--radius-panel)] border border-success/40 bg-success/8 p-5">
            <p className="text-xl font-semibold">
              Good news! We found {result.matchCount}{' '}
              {result.matchCount === 1 ? 'member who' : 'members who'} can help.
            </p>
            <p className="mt-1 text-muted">
              {describeTarget(result.parsed)} · {STRENGTH[result.strength]}
            </p>
            <p className="mt-3 text-[15px]">
              {signedIn
                ? 'Post the ask and we will ask them for you. Names stay private until someone accepts.'
                : 'Sign in to connect. Names stay private until someone accepts your ask.'}
            </p>
            <Button className="mt-4" onClick={() => router.push(next)}>
              {signedIn ? 'Post this ask' : 'Sign in to connect'}
            </Button>
          </div>
        ) : null}
        {result?.parsed && result.matchCount === 0 ? (
          <div className="rounded-[var(--radius-panel)] border border-line bg-surface p-5">
            <p className="text-lg font-semibold">No match yet.</p>
            <p className="mt-1 text-muted">
              {describeTarget(result.parsed)}. Post the ask and we will notify you when a member
              adds someone there.
            </p>
            <Button asChild variant="outline" className="mt-4">
              <Link href={next}>{signedIn ? 'Post this ask' : 'Sign in to post the ask'}</Link>
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
