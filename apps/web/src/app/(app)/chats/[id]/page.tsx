'use client';

import {
  OUTCOME_LABELS,
  OUTCOMES,
  type IntroductionView,
  type MessageView,
  type Outcome,
  type TestimonialView,
} from '@rnp/shared';
import { Send } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { PersonLine } from '@/components/network-bits';
import { Stars } from '@/components/points-bits';
import { ReportButton } from '@/components/report-button';
import { ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api-client';
import { describeTarget, formatRupees } from '@/lib/network';
import { errorMessage, useApi } from '@/lib/use-api';
import { cn, formatRelative } from '@/lib/utils';

const POLL_MS = 5_000;

/**
 * After a positive outcome the asker can thank the member who made the introduction. The
 * testimonial shows on that member's profile once they approve it.
 */
function TestimonialForm({ intro }: { intro: IntroductionView }) {
  const written = useApi(
    () => api.get<{ items: TestimonialView[] }>('/v1/testimonials/written'),
    [],
  );
  const [rating, setRating] = useState(5);
  const [text, setText] = useState('');
  const [dealValue, setDealValue] = useState(intro.myOutcome?.dealValue?.toString() ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!written.data) return null;
  const existing = written.data.items.find((t) => t.introductionId === intro.id);
  if (existing) {
    return (
      <Panel>
        <h2 className="mb-2 font-semibold">Your testimonial</h2>
        <Stars rating={existing.rating} />
        <p className="mt-1 text-[15px]">“{existing.text}”</p>
        <p className="mt-2 text-sm text-muted">
          {existing.status === 'PENDING'
            ? `Waiting for ${intro.other.name} to approve it.`
            : existing.status === 'APPROVED'
              ? 'Shown on their profile.'
              : 'Not shown on their profile.'}
        </p>
      </Panel>
    );
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/v1/testimonials', {
        introductionId: intro.id,
        rating,
        text: text.trim(),
        dealValue: dealValue === '' ? undefined : Number(dealValue),
      });
      await written.reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <h2 className="mb-1 font-semibold">Thank {intro.other.name}</h2>
      <p className="mb-3 text-sm text-muted">
        Write a testimonial. It shows on their profile after they approve it.
      </p>
      <form onSubmit={submit} className="space-y-3">
        <fieldset>
          <legend className="text-sm font-medium">Rating</legend>
          <div className="mt-1 flex gap-1" role="radiogroup">
            {[1, 2, 3, 4, 5].map((n) => (
              <label
                key={n}
                className={cn(
                  'flex size-9 cursor-pointer items-center justify-center rounded-[var(--radius-control)] border text-sm font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand',
                  rating === n ? 'border-brand bg-brand/10 text-brand' : 'border-line',
                )}
              >
                <input
                  type="radio"
                  name="rating"
                  className="sr-only"
                  checked={rating === n}
                  onChange={() => setRating(n)}
                />
                {n}
                <span className="sr-only"> stars</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="space-y-1.5">
          <Label htmlFor="testimonial-text">What did they do for you?</Label>
          <Textarea
            id="testimonial-text"
            minLength={10}
            maxLength={1000}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="testimonial-value">Deal value in ₹ (optional)</Label>
          <Input
            id="testimonial-value"
            type="number"
            inputMode="numeric"
            min={0}
            value={dealValue}
            onChange={(event) => setDealValue(event.target.value)}
          />
        </div>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Button type="submit" disabled={busy || text.trim().length < 10}>
          {busy ? 'Sending…' : 'Send testimonial'}
        </Button>
      </form>
    </Panel>
  );
}

function OutcomeForm({
  intro,
  onSaved,
}: {
  intro: IntroductionView;
  onSaved: () => Promise<void>;
}) {
  const [outcome, setOutcome] = useState<Outcome>('INTRO_DONE');
  const [dealValue, setDealValue] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post(`/v1/introductions/${intro.id}/outcome`, {
        outcome,
        dealValue:
          outcome === 'BUSINESS_CLOSED' && dealValue !== '' ? Number(dealValue) : undefined,
        feedback: feedback.trim() || undefined,
      });
      await onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <fieldset className="space-y-1.5">
        <legend className="mb-1 text-sm font-medium">How did it go?</legend>
        {OUTCOMES.map((value) => (
          <label key={value} className="flex items-center gap-2 text-[15px]">
            <input
              type="radio"
              name="outcome"
              checked={outcome === value}
              onChange={() => setOutcome(value)}
            />
            {OUTCOME_LABELS[value]}
          </label>
        ))}
      </fieldset>
      {outcome === 'BUSINESS_CLOSED' ? (
        <div className="space-y-1.5">
          <Label htmlFor="deal-value">Deal value in ₹ (optional)</Label>
          <Input
            id="deal-value"
            type="number"
            inputMode="numeric"
            min={0}
            value={dealValue}
            onChange={(event) => setDealValue(event.target.value)}
          />
        </div>
      ) : null}
      <div className="space-y-1.5">
        <Label htmlFor="feedback">Feedback (optional)</Label>
        <Textarea
          id="feedback"
          className="min-h-16"
          maxLength={1000}
          value={feedback}
          onChange={(event) => setFeedback(event.target.value)}
        />
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button type="submit" size="sm" disabled={busy}>
        {busy ? 'Saving…' : 'Record outcome'}
      </Button>
    </form>
  );
}

export default function ChatPage() {
  const { id } = useParams<{ id: string }>();
  const intro = useApi(() => api.get<IntroductionView>(`/v1/introductions/${id}`), [id]);
  const [messages, setMessages] = useState<MessageView[] | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const lastSeen = useRef<string | null>(null);

  const markRead = useCallback(() => {
    void api.post(`/v1/introductions/${id}/read`).catch(() => undefined);
  }, [id]);

  // Initial load, then poll for messages newer than the last one received.
  useEffect(() => {
    let cancelled = false;
    lastSeen.current = null;
    api
      .get<{ items: MessageView[] }>(`/v1/introductions/${id}/messages`)
      .then((res) => {
        if (cancelled) return;
        setMessages(res.items);
        lastSeen.current = res.items.at(-1)?.createdAt ?? null;
        markRead();
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err);
      });
    const timer = setInterval(() => {
      api
        .get<{ items: MessageView[] }>(`/v1/introductions/${id}/messages`, {
          after: lastSeen.current ?? undefined,
        })
        .then((res) => {
          if (cancelled || res.items.length === 0) return;
          lastSeen.current = res.items.at(-1)!.createdAt;
          setMessages((current) => {
            const known = new Set((current ?? []).map((m) => m.id));
            return [...(current ?? []), ...res.items.filter((m) => !known.has(m.id))];
          });
          if (res.items.some((m) => !m.mine)) markRead();
        })
        .catch(() => undefined);
    }, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [id, markRead]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [messages?.length]);

  async function send(event?: FormEvent) {
    event?.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setSendError(null);
    try {
      const message = await api.post<MessageView>(`/v1/introductions/${id}/messages`, { body });
      setMessages((current) => [...(current ?? []), message]);
      lastSeen.current = message.createdAt;
      setDraft('');
    } catch (err) {
      setSendError(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  }

  if (intro.error) return <ErrorState error={intro.error} onRetry={() => void intro.reload()} />;
  if (!intro.data) return <LoadingList rows={2} />;
  const data = intro.data;
  const active = data.status === 'ACTIVE';

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
      <section aria-label="Conversation" className="flex min-h-[60dvh] flex-col">
        <div className="mb-3">
          <Link href="/chats" className="text-sm text-muted underline-offset-4 hover:underline">
            ← All chats
          </Link>
          <h1 className="mt-1 text-xl font-semibold">
            <PersonLine person={data.other} />
          </h1>
          <p className="text-sm text-muted">
            {data.role === 'ASKER' ? 'Can introduce you: ' : 'Their ask: '}
            {describeTarget(data.target)}
          </p>
        </div>

        <div className="flex-1 space-y-2 rounded-[var(--radius-panel)] border border-line bg-surface p-3 sm:p-4">
          {loadError ? <ErrorState error={loadError} /> : null}
          {!messages && !loadError ? <p className="text-muted">Loading messages…</p> : null}
          {messages && messages.length === 0 ? (
            <p className="py-6 text-center text-[15px] text-muted">
              {data.role === 'HOLDER'
                ? 'Say hello and explain how you will make the introduction.'
                : 'Say hello and thank them for helping.'}
            </p>
          ) : null}
          <ol className="space-y-2" aria-live="polite">
            {messages?.map((message) => (
              <li
                key={message.id}
                className={cn('flex', message.mine ? 'justify-end' : 'justify-start')}
              >
                <div
                  className={cn(
                    'max-w-[85%] rounded-[var(--radius-panel)] px-3 py-2 text-[15px]',
                    message.mine ? 'bg-brand text-brand-ink' : 'bg-accent',
                  )}
                >
                  <p className="whitespace-pre-line break-words">{message.body}</p>
                  <p
                    className={cn(
                      'mt-1 text-xs',
                      message.mine ? 'text-brand-ink/80' : 'text-muted',
                    )}
                  >
                    {formatRelative(message.createdAt)}
                    {message.mine && message.readAt ? ' · Read' : ''}
                  </p>
                  {!message.mine ? (
                    <ReportButton
                      targetType="MESSAGE"
                      targetId={message.id}
                      what="this message"
                      className="-mb-1 -ml-2 h-7 text-xs"
                    />
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
          <div ref={bottomRef} />
        </div>

        {active ? (
          <form onSubmit={send} className="mt-3 flex items-end gap-2">
            <label htmlFor="message" className="sr-only">
              Message
            </label>
            <Textarea
              id="message"
              className="min-h-12 flex-1"
              rows={2}
              maxLength={4000}
              placeholder="Write a message"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onKeyDown}
            />
            <Button type="submit" size="icon" aria-label="Send" disabled={sending || !draft.trim()}>
              <Send aria-hidden="true" />
            </Button>
          </form>
        ) : (
          <Alert tone="info" className="mt-3">
            This chat is closed. Both of you recorded the outcome.
          </Alert>
        )}
        {sendError ? (
          <Alert tone="danger" className="mt-2">
            {sendError}
          </Alert>
        ) : null}
      </section>

      <aside aria-label="Outcome" className="space-y-3">
        <Panel>
          <h2 className="mb-2 font-semibold">The ask</h2>
          <p className="whitespace-pre-line text-[15px]">{data.purpose}</p>
        </Panel>
        <Panel>
          <h2 className="mb-2 font-semibold">Outcome</h2>
          {data.myOutcome ? (
            <p className="text-[15px]">
              You: {OUTCOME_LABELS[data.myOutcome.outcome]}
              {data.myOutcome.dealValue !== null
                ? ` (${formatRupees(data.myOutcome.dealValue)})`
                : ''}
            </p>
          ) : (
            <OutcomeForm intro={data} onSaved={intro.reload} />
          )}
          <p className="mt-3 text-sm text-muted">
            {data.otherOutcome
              ? `${data.other.name}: ${OUTCOME_LABELS[data.otherOutcome.outcome]}`
              : `${data.other.name} has not recorded an outcome yet.`}
          </p>
        </Panel>
        {data.role === 'ASKER' &&
        (data.myOutcome?.outcome === 'INTRO_DONE' ||
          data.myOutcome?.outcome === 'BUSINESS_CLOSED') ? (
          <TestimonialForm intro={data} />
        ) : null}
      </aside>
    </div>
  );
}
