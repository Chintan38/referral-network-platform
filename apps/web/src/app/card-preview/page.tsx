'use client';

import type { PublicCardView } from '@rnp/shared';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect } from 'react';
import { CardRenderer } from '@/components/card/card-renderer';
import { ErrorState } from '@/components/states';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/use-api';

/** The owner's own card as visitors will see it, drafts included. */
export default function CardPreviewPage() {
  return (
    <Suspense fallback={null}>
      <Preview />
    </Suspense>
  );
}

/** With ?design=draft it shows the unpublished design from the editor. */
function Preview() {
  const { status } = useAuth();
  const router = useRouter();
  const designDraft = useSearchParams().get('design') === 'draft';
  useEffect(() => {
    if (status === 'anonymous') router.replace('/login?next=/card-preview');
  }, [status, router]);
  const preview = useApi(
    () =>
      status === 'authenticated'
        ? api.get<PublicCardView>(
            '/v1/cards/me/preview',
            designDraft ? { design: 'draft' } : undefined,
          )
        : Promise.resolve(null),
    [status, designDraft],
  );
  if (preview.error) {
    return (
      <main className="mx-auto max-w-md px-4 py-16">
        <ErrorState error={preview.error} onRetry={() => void preview.reload()} />
        <p className="mt-4">
          <Link className="underline" href="/card">
            Back to my card
          </Link>
        </p>
      </main>
    );
  }
  if (!preview.data) {
    return (
      <main className="flex min-h-dvh items-center justify-center" aria-busy="true">
        <span className="sr-only">Loading preview…</span>
      </main>
    );
  }
  return (
    <CardRenderer
      view={preview.data}
      interactive={false}
      banner={
        <div className="crd-demo-bar" role="region" aria-label="Preview">
          <span>{designDraft ? 'Preview of your unpublished design' : 'Preview of your card'}</span>
          <Link href={designDraft ? '/card/design' : '/card'}>
            {designDraft ? 'Back to the editor' : 'Edit card'}
          </Link>
        </div>
      }
    />
  );
}
