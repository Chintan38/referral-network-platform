'use client';

import type { PublicCardView } from '@rnp/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { CardRenderer, countsVisits, sendCardEvent } from '@/components/card/card-renderer';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';

/** The public digital card: /u/<username>. */
export default function PublicCardPage() {
  const { username } = useParams<{ username: string }>();
  const card = useApi(
    () =>
      api.get<PublicCardView>(`/v1/public/cards/${encodeURIComponent(username)}`, undefined, {
        auth: false,
      }),
    [username],
  );
  const counted = useRef<string | null>(null);

  useEffect(() => {
    if (card.data && counted.current !== card.data.username) {
      counted.current = card.data.username;
      if (countsVisits(card.data)) sendCardEvent(card.data.username, 'VIEW');
      document.title = card.data.content.displayName ?? 'Digital card';
    }
  }, [card.data]);

  if (card.error && !card.data) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 px-4 text-center">
        <h1 className="text-2xl font-semibold">
          {card.error.status === 404 ? 'This card does not exist' : 'The card could not be loaded'}
        </h1>
        <p className="text-muted">
          {card.error.status === 404
            ? 'The address may be wrong, or the owner has not published the card yet.'
            : errorMessage(card.error)}
        </p>
        <Link className="underline" href="/themes">
          Make your own digital card
        </Link>
      </main>
    );
  }
  if (!card.data) {
    return (
      <main className="flex min-h-dvh items-center justify-center" aria-busy="true">
        <span className="sr-only">Loading card…</span>
        <div className="size-24 animate-pulse rounded-full bg-line" />
      </main>
    );
  }
  return (
    <CardRenderer
      view={card.data}
      footer={
        <Link href="/themes" style={{ color: 'inherit' }}>
          Make your own digital card
        </Link>
      }
    />
  );
}
