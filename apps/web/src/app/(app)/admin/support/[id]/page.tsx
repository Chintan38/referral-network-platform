'use client';

import type { SupportTicketDetail } from '@rnp/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { ErrorState, LoadingList } from '@/components/states';
import { SupportThread } from '@/components/support-thread';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';
import { useApi } from '@/lib/use-api';

function AdminTicket() {
  const { id } = useParams<{ id: string }>();
  const { data, error, reload } = useApi(
    () => api.get<SupportTicketDetail>(`/v1/admin/support/tickets/${id}`),
    [id],
  );
  if (error) return <ErrorState error={error} onRetry={() => void reload()} />;
  if (!data) return <LoadingList rows={2} />;
  const setStatus = async (status: 'OPEN' | 'CLOSED') => {
    await api.post(`/v1/admin/support/tickets/${id}/status`, { status });
    await reload();
  };
  return (
    <>
      <PageHeader
        title={data.subject}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href={`/people/${data.member.userId}`}>Member profile</Link>
            </Button>
            <Button asChild variant="ghost">
              <Link href="/admin/support">All tickets</Link>
            </Button>
          </>
        }
      />
      <SupportThread
        ticket={data}
        staff
        onReply={async (body) => {
          await api.post(`/v1/admin/support/tickets/${id}/messages`, { body });
          await reload();
        }}
        actions={
          data.status === 'CLOSED' ? (
            <Button size="sm" variant="outline" onClick={() => void setStatus('OPEN')}>
              Reopen
            </Button>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => void setStatus('CLOSED')}>
              Close ticket
            </Button>
          )
        }
      />
    </>
  );
}

export default function AdminTicketPage() {
  return (
    <RequirePermission permission="admin.support">
      <AdminTicket />
    </RequirePermission>
  );
}
