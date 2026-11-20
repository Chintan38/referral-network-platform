'use client';

import { TICKET_CATEGORY_LABELS, type SupportTicketDetail, type TicketStatus } from '@rnp/shared';
import { useState, type FormEvent } from 'react';
import { Panel } from './states';
import { Alert } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Label } from './ui/label';
import { Textarea } from './ui/textarea';
import { errorMessage } from '@/lib/use-api';
import { cn, formatRelative } from '@/lib/utils';

export const TICKET_STATUS: Record<
  TicketStatus,
  { label: string; tone: 'warning' | 'success' | 'neutral' }
> = {
  OPEN: { label: 'Waiting for support', tone: 'warning' },
  ANSWERED: { label: 'Answered', tone: 'success' },
  CLOSED: { label: 'Closed', tone: 'neutral' },
};

/** A ticket's messages and a reply box, for members (`staff` false) and admins. */
export function SupportThread({
  ticket,
  staff,
  onReply,
  actions,
}: {
  ticket: SupportTicketDetail;
  staff: boolean;
  onReply: (body: string) => Promise<unknown>;
  actions?: React.ReactNode;
}) {
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onReply(body.trim());
      setBody('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={TICKET_STATUS[ticket.status].tone}>{TICKET_STATUS[ticket.status].label}</Badge>
        <Badge>{TICKET_CATEGORY_LABELS[ticket.category]}</Badge>
        {staff ? <span className="text-sm text-muted">From {ticket.member.name}</span> : null}
        <span className="ml-auto flex gap-2">{actions}</span>
      </div>
      <ol className="space-y-3">
        {ticket.messages.map((m) => {
          const own = m.fromStaff === staff;
          return (
            <li key={m.id} className={cn('flex', own ? 'justify-end' : 'justify-start')}>
              <div
                className={cn(
                  'max-w-[85%] rounded-[var(--radius-panel)] px-3 py-2 text-[15px]',
                  own ? 'bg-brand text-brand-ink' : 'bg-accent',
                )}
              >
                <p className={cn('text-xs', own ? 'text-brand-ink/80' : 'text-muted')}>
                  {m.authorName} · {formatRelative(m.createdAt)}
                </p>
                <p className="mt-1 whitespace-pre-line break-words">{m.body}</p>
              </div>
            </li>
          );
        })}
      </ol>
      {ticket.status === 'CLOSED' && !staff ? (
        <p className="text-sm text-muted">This ticket is closed. Writing a reply opens it again.</p>
      ) : null}
      <Panel>
        <form onSubmit={submit} className="space-y-2">
          <Label htmlFor="ticket-reply">{staff ? 'Answer' : 'Reply'}</Label>
          <Textarea
            id="ticket-reply"
            maxLength={4000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <Button type="submit" disabled={busy || !body.trim()}>
            {busy ? 'Sending…' : staff ? 'Send answer' : 'Send reply'}
          </Button>
        </form>
      </Panel>
    </div>
  );
}
