'use client';

import type { PublicCardView } from '@rnp/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { CardRenderer } from '@/components/card/card-renderer';
import { ErrorState } from '@/components/states';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/use-api';

/** A launch theme drawn with its demo content. */
export default function ThemeDemoPage() {
  const { key } = useParams<{ key: string }>();
  const { status } = useAuth();
  const demo = useApi(
    () =>
      api.get<PublicCardView>(
        `/v1/public/card-themes/${encodeURIComponent(key)}/demo-card`,
        undefined,
        { auth: false },
      ),
    [key],
  );
  if (demo.error && !demo.data) {
    return (
      <main className="mx-auto max-w-md px-4 py-16">
        <ErrorState error={demo.error} onRetry={() => void demo.reload()} />
        <p className="mt-4">
          <Link className="underline" href="/themes">
            All themes
          </Link>
        </p>
      </main>
    );
  }
  if (!demo.data) {
    return (
      <main className="flex min-h-dvh items-center justify-center" aria-busy="true">
        <span className="sr-only">Loading theme…</span>
      </main>
    );
  }
  const use = `/card?theme=${encodeURIComponent(key)}`;
  return (
    <CardRenderer
      view={demo.data}
      interactive={false}
      banner={
        <div className="crd-demo-bar" role="region" aria-label="Theme preview">
          <span>Demo: {demo.data.theme.meta.name}</span>
          <Link href="/themes">All themes</Link>
          <Link href={status === 'authenticated' ? use : `/login?next=${encodeURIComponent(use)}`}>
            Use this theme
          </Link>
        </div>
      }
    />
  );
}
