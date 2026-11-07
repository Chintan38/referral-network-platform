'use client';

import type { TestimonialView } from '@rnp/shared';
import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { TestimonialCard } from '@/components/points-bits';
import { RequirePermission } from '@/components/require-permission';
import { EmptyState, ErrorState, LoadingList } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';

/** Approved testimonials; admins choose which ones appear on the home page. */
function TestimonialsAdmin() {
  const { data, error, reload } = useApi(
    () => api.get<{ items: TestimonialView[] }>('/v1/admin/testimonials'),
    [],
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function feature(t: TestimonialView) {
    setBusy(t.id);
    setActionError(null);
    try {
      await api.post(`/v1/admin/testimonials/${t.id}/feature`, { featured: !t.featured });
      await reload();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Testimonials"
        description="Testimonials members approved for their profiles. Featured ones (up to 6, newest first) appear on the home page."
      />
      {actionError ? (
        <Alert tone="danger" className="mb-4">
          {actionError}
        </Alert>
      ) : null}
      {error ? (
        <ErrorState error={error} onRetry={() => void reload()} />
      ) : !data ? (
        <LoadingList rows={3} />
      ) : data.items.length === 0 ? (
        <EmptyState title="No approved testimonials yet" />
      ) : (
        <ul className="space-y-3">
          {data.items.map((t) => (
            <li key={t.id} className="space-y-2">
              <TestimonialCard testimonial={t} />
              <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
                About {t.subject.name}
                {t.featured ? <Badge tone="brand">On the home page</Badge> : null}
                <Button
                  size="sm"
                  variant={t.featured ? 'outline' : 'default'}
                  disabled={busy === t.id}
                  onClick={() => void feature(t)}
                >
                  {t.featured ? 'Remove from home page' : 'Feature on home page'}
                </Button>
              </p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function AdminTestimonialsPage() {
  return (
    <RequirePermission permission="testimonials.moderate">
      <TestimonialsAdmin />
    </RequirePermission>
  );
}
