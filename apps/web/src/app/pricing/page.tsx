'use client';

import type { PlanView } from '@rnp/shared';
import Link from 'next/link';
import { PlanCard } from '@/components/billing/billing-bits';
import { PublicShell } from '@/components/public-shell';
import { ErrorState, LoadingList } from '@/components/states';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/use-api';

/** Public pricing page. */
export default function PricingPage() {
  const { status } = useAuth();
  const plans = useApi(
    () => api.get<{ items: PlanView[] }>('/v1/public/plans', undefined, { auth: false }),
    [],
  );
  const go = (path: string) =>
    status === 'authenticated' ? path : `/login?next=${encodeURIComponent(path)}`;
  return (
    <PublicShell>
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-5">
        <h1 className="text-2xl font-semibold sm:text-[28px]">Plans</h1>
        <p className="mt-1 max-w-2xl text-muted">
          Start free. Upgrade for premium card themes, unlimited Asks and boost credits. Prices
          exclude GST.
        </p>
        <div className="mt-6">
          {plans.error ? (
            <ErrorState error={plans.error} onRetry={() => void plans.reload()} />
          ) : !plans.data ? (
            <LoadingList rows={2} />
          ) : (
            <div className="grid gap-4 md:grid-cols-3">
              {plans.data.items.map((p) => (
                <PlanCard
                  key={p.id}
                  plan={p}
                  action={
                    <Button asChild variant={p.pricePaise ? 'default' : 'outline'}>
                      <Link href={go(p.pricePaise ? `/checkout?plan=${p.key}` : '/billing')}>
                        {p.pricePaise ? `Choose ${p.name}` : 'Start free'}
                      </Link>
                    </Button>
                  }
                />
              ))}
            </div>
          )}
        </div>
      </main>
    </PublicShell>
  );
}
