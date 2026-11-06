'use client';

import type { ConnectionView } from '@rnp/shared';
import { useParams, useRouter } from 'next/navigation';
import { ConnectionForm } from '@/components/connection-form';
import { PageHeader } from '@/components/page-header';
import { ErrorState, LoadingList } from '@/components/states';
import { api } from '@/lib/api-client';
import { useApi } from '@/lib/use-api';

export default function EditConnectionPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data, error, reload } = useApi(
    () => api.get<ConnectionView>(`/v1/connections/${id}`),
    [id],
  );
  return (
    <>
      <PageHeader title="Edit connection" />
      {error ? (
        <ErrorState error={error} onRetry={() => void reload()} />
      ) : !data ? (
        <LoadingList rows={2} />
      ) : (
        <ConnectionForm existing={data} onSaved={() => router.push('/connections')} />
      )}
    </>
  );
}
