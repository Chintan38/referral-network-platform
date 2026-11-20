'use client';

import {
  TICKET_CATEGORIES,
  TICKET_CATEGORY_LABELS,
  type SupportTicketDetail,
  type SupportTicketView,
  type TicketCategory,
} from '@rnp/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState, LoadingList, Panel } from '@/components/states';
import { TICKET_STATUS } from '@/components/support-thread';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';
import { formatRelative } from '@/lib/utils';

function NewTicket() {
  const router = useRouter();
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<TicketCategory>('OTHER');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const ticket = await api.post<SupportTicketDetail>('/v1/support/tickets', {
        subject: subject.trim(),
        category,
        body: body.trim(),
      });
      router.push(`/support/${ticket.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Panel>
      <h2 className="mb-3 font-semibold">Ask for help</h2>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-[1fr_14rem]">
          <div className="space-y-1.5">
            <Label htmlFor="ticket-subject">Subject</Label>
            <Input
              id="ticket-subject"
              maxLength={150}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ticket-category">About</Label>
            <Select
              id="ticket-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as TicketCategory)}
            >
              {TICKET_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {TICKET_CATEGORY_LABELS[c]}
                </option>
              ))}
            </Select>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ticket-body">How can we help?</Label>
          <Textarea
            id="ticket-body"
            maxLength={4000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Button
          type="submit"
          disabled={busy || subject.trim().length < 3 || body.trim().length < 3}
        >
          {busy ? 'Sending…' : 'Send to support'}
        </Button>
      </form>
    </Panel>
  );
}

/** Help and support: the member's tickets and a form to open one. */
export default function SupportPage() {
  const { data, error, reload } = useApi(
    () => api.get<{ items: SupportTicketView[] }>('/v1/support/tickets'),
    [],
  );
  return (
    <>
      <PageHeader
        title="Help and support"
        description="Write to the support team. You get an email and a notification when they answer."
      />
      <div className="max-w-3xl space-y-6">
        <NewTicket />
        <section aria-labelledby="tickets-title">
          <h2 id="tickets-title" className="mb-3 font-semibold">
            Your tickets
          </h2>
          {error ? (
            <ErrorState error={error} onRetry={() => void reload()} />
          ) : !data ? (
            <LoadingList rows={2} />
          ) : data.items.length === 0 ? (
            <EmptyState title="No tickets yet" />
          ) : (
            <ul className="divide-y divide-line rounded-[var(--radius-panel)] border border-line bg-surface">
              {data.items.map((t) => (
                <li key={t.id}>
                  <Link
                    href={`/support/${t.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-accent"
                  >
                    <span className="font-medium">{t.subject}</span>
                    <span className="flex items-center gap-2 text-sm text-muted">
                      {formatRelative(t.lastMessageAt)}
                      <Badge tone={TICKET_STATUS[t.status].tone}>
                        {TICKET_STATUS[t.status].label}
                      </Badge>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
