'use client';

import type { TestimonialView } from '@rnp/shared';
import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { TestimonialCard } from '@/components/points-bits';
import { EmptyState, ErrorState, LoadingList } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';

const STATUS = {
  PENDING: { label: 'Waiting for approval', tone: 'warning' },
  APPROVED: { label: 'Shown on profile', tone: 'success' },
  REJECTED: { label: 'Not shown', tone: 'neutral' },
} as const;

/** Testimonials about me (approve or reject) and testimonials I wrote. */
export default function TestimonialsPage() {
  const received = useApi(
    () => api.get<{ items: TestimonialView[] }>('/v1/testimonials/received'),
    [],
  );
  const written = useApi(
    () => api.get<{ items: TestimonialView[] }>('/v1/testimonials/written'),
    [],
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function review(id: string, decision: 'approve' | 'reject') {
    setBusy(id);
    setError(null);
    try {
      await api.post(`/v1/testimonials/${id}/${decision}`);
      await received.reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Testimonials"
        description="Members you introduced can thank you with a testimonial. Approve it to show it on your profile and earn points."
      />
      {error ? (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      ) : null}
      <section aria-labelledby="received-title" className="mb-10">
        <h2 id="received-title" className="mb-3 font-semibold">
          About you
        </h2>
        {received.error ? (
          <ErrorState error={received.error} onRetry={() => void received.reload()} />
        ) : !received.data ? (
          <LoadingList rows={2} />
        ) : received.data.items.length === 0 ? (
          <EmptyState title="No testimonials yet">
            When you make an introduction that works out, the member you helped can write one.
          </EmptyState>
        ) : (
          <ul className="space-y-3">
            {received.data.items.map((t) => (
              <li key={t.id} className="space-y-2">
                <TestimonialCard testimonial={t} />
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={STATUS[t.status].tone}>{STATUS[t.status].label}</Badge>
                  {t.status === 'PENDING' ? (
                    <>
                      <Button
                        size="sm"
                        disabled={busy === t.id}
                        onClick={() => void review(t.id, 'approve')}
                      >
                        Approve and show
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy === t.id}
                        onClick={() => void review(t.id, 'reject')}
                      >
                        Do not show
                      </Button>
                    </>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="written-title">
        <h2 id="written-title" className="mb-3 font-semibold">
          Written by you
        </h2>
        {written.error ? (
          <ErrorState error={written.error} onRetry={() => void written.reload()} />
        ) : !written.data ? (
          <LoadingList rows={1} />
        ) : written.data.items.length === 0 ? (
          <p className="text-[15px] text-muted">
            After an introduction works out, write a testimonial from the chat.
          </p>
        ) : (
          <ul className="space-y-3">
            {written.data.items.map((t) => (
              <li key={t.id} className="space-y-2">
                <TestimonialCard testimonial={t} show="subject" />
                <Badge tone={STATUS[t.status].tone}>{STATUS[t.status].label}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
