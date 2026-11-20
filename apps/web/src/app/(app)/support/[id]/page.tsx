'use client';

import type { SupportTicketDetail } from '@rnp/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { ErrorState, LoadingList } from '@/components/states';
import { SupportThread } from '@/components/support-thread';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';
import { useApi } from '@/lib/use-api';

export default function SupportTicketPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, reload } = useApi(
    () => api.get<SupportTicketDetail>(`/v1/support/tickets/${id}`),
    [id],
  );
  if (error) return <ErrorState error={error} onRetry={() => void reload()} />;
  if (!data) return <LoadingList rows={2} />;
  return (
    <>
      <PageHeader
        title={data.subject}
        actions={
          <Button asChild variant="outline">
            <Link href="/support">All tickets</Link>
          </Button>
        }
      />
      <SupportThread
        ticket={data}
        staff={false}
        onReply={async (body) => {
          await api.post(`/v1/support/tickets/${id}/messages`, { body });
          await reload();
        }}
        actions={
          data.status !== 'CLOSED' ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                await api.post(`/v1/support/tickets/${id}/close`);
                await reload();
              }}
            >
              Close ticket
            </Button>
          ) : null
        }
      />
    </>
  );
}
