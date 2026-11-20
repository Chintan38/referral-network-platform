'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ApiRequestError, api } from '@/lib/api-client';

/**
 * Where an NFC chip points: /t/<code>. Looks up the card the chip is linked to now and opens
 * it, so a chip can be re-pointed without reprogramming.
 */
export default function NfcTapPage() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ username: string }>(`/v1/public/nfc/${encodeURIComponent(code)}`, undefined, {
        auth: false,
      })
      .then(({ username }) => {
        if (!cancelled) router.replace(`/u/${encodeURIComponent(username)}?src=nfc`);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setProblem(
          err instanceof ApiRequestError && err.status === 404
            ? 'This card is not linked to a digital card yet.'
            : 'The card could not be opened. Check your connection and try again.',
        );
      });
    return () => {
      cancelled = true;
    };
  }, [code, router]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 px-4 text-center">
      {problem ? (
        <>
          <h1 className="text-2xl font-semibold">{problem}</h1>
          <Link className="underline" href="/themes">
            Make your own digital card
          </Link>
        </>
      ) : (
        <p aria-busy="true">Opening the card…</p>
      )}
    </main>
  );
}
