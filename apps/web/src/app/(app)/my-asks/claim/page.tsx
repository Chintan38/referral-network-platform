'use client';

import type { MagicAskClaimResult } from '@rnp/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { LoadingList } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';
import { clearPendingClaim, readPendingClaim, type PendingClaim } from '@/lib/magic-claim';
import { errorMessage } from '@/lib/use-api';

/** Turns the Magic Ask search made on the home page into an ask. */
export default function ClaimMagicAskPage() {
  const router = useRouter();
  const started = useRef(false);
  const [claim] = useState<PendingClaim | null>(() =>
    typeof window === 'undefined' ? null : readPendingClaim(),
  );
  const [result, setResult] = useState<MagicAskClaimResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!claim || started.current) return;
    started.current = true;
    api
      .post<MagicAskClaimResult>('/v1/magic-ask/claim', { token: claim.token })
      .then((res) => {
        clearPendingClaim();
        if (res.status === 'CREATED' && res.ask) router.replace(`/my-asks/${res.ask.id}`);
        else setResult(res);
      })
      .catch((err: unknown) => {
        clearPendingClaim();
        setError(errorMessage(err));
      });
  }, [claim, router]);

  return (
    <>
      <PageHeader title="Your search" description={claim ? `“${claim.query}”` : undefined} />
      {!claim ? (
        <Alert tone="info" className="max-w-2xl">
          There is no saved search to continue.{' '}
          <Link className="underline underline-offset-4" href="/my-asks/new">
            Post an ask
          </Link>{' '}
          instead.
        </Alert>
      ) : error ? (
        <Alert tone="danger" className="max-w-2xl">
          {error}{' '}
          <Link className="underline underline-offset-4" href="/my-asks/new">
            Post the ask yourself
          </Link>
          .
        </Alert>
      ) : result?.status === 'NEEDS_CONNECTIONS' ? (
        <Alert tone="info" className="max-w-2xl">
          <p className="font-semibold">Your search is saved.</p>
          <p className="mt-1">
            Add {result.required - result.current} more{' '}
            {result.required - result.current === 1 ? 'connection' : 'connections'} and we will post
            the ask for you automatically. Members who give get.
          </p>
          <Button asChild className="mt-3">
            <Link href="/connections/new">Add a connection</Link>
          </Button>
        </Alert>
      ) : (
        <LoadingList rows={1} />
      )}
    </>
  );
}
