'use client';

import type { PlatformAnnouncementView } from '@rnp/shared';
import { useState, type FormEvent } from 'react';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { EmptyState, ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api-client';
import { formatDate } from '@/lib/network';
import { errorMessage, useApi } from '@/lib/use-api';

function state(a: PlatformAnnouncementView): {
  label: string;
  tone: 'success' | 'neutral' | 'warning';
} {
  const now = Date.now();
  if (new Date(a.startsAt).getTime() > now) return { label: 'Scheduled', tone: 'warning' };
  if (a.endsAt && new Date(a.endsAt).getTime() <= now) return { label: 'Ended', tone: 'neutral' };
  return { label: 'Showing now', tone: 'success' };
}

function AnnouncementsAdmin() {
  const { data, error, reload } = useApi(
    () => api.get<{ items: PlatformAnnouncementView[] }>('/v1/admin/announcements'),
    [],
  );
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [important, setImportant] = useState(false);
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  async function publish(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await api.post('/v1/admin/announcements', {
        title: title.trim(),
        body: body.trim(),
        important,
        startsAt: startsAt ? new Date(startsAt).toISOString() : undefined,
        endsAt: endsAt ? new Date(endsAt).toISOString() : undefined,
      });
      setTitle('');
      setBody('');
      setImportant(false);
      setStartsAt('');
      setEndsAt('');
      setMessage({ tone: 'success', text: 'Published.' });
      await reload();
    } catch (err) {
      setMessage({ tone: 'danger', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  async function remove(a: PlatformAnnouncementView) {
    if (!window.confirm(`Remove "${a.title}"?`)) return;
    try {
      await api.delete(`/v1/admin/announcements/${a.id}`);
      await reload();
    } catch (err) {
      setMessage({ tone: 'danger', text: errorMessage(err) });
    }
  }

  return (
    <>
      <PageHeader
        title="Announcements"
        description="A banner at the top of every member's pages while it is current. Members can dismiss it. For one group only, post in that group's space."
      />
      <div className="max-w-3xl space-y-6">
        <Panel>
          <h2 className="mb-3 font-semibold">New announcement</h2>
          <form onSubmit={publish} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="a-title">Title</Label>
              <Input
                id="a-title"
                maxLength={150}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="a-body">Message</Label>
              <Textarea
                id="a-body"
                maxLength={2000}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="a-start">Show from (optional)</Label>
                <Input
                  id="a-start"
                  type="datetime-local"
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="a-end">Show until (optional)</Label>
                <Input
                  id="a-end"
                  type="datetime-local"
                  value={endsAt}
                  onChange={(e) => setEndsAt(e.target.value)}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-[15px]">
              <input
                type="checkbox"
                checked={important}
                onChange={(e) => setImportant(e.target.checked)}
              />
              Important (highlighted)
            </label>
            {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
            <Button
              type="submit"
              disabled={busy || title.trim().length < 3 || body.trim().length < 3}
            >
              Publish
            </Button>
          </form>
        </Panel>
        {error ? (
          <ErrorState error={error} onRetry={() => void reload()} />
        ) : !data ? (
          <LoadingList rows={2} />
        ) : data.items.length === 0 ? (
          <EmptyState title="No announcements yet" />
        ) : (
          <ul className="space-y-3">
            {data.items.map((a) => {
              const s = state(a);
              return (
                <li key={a.id}>
                  <Panel>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 className="font-semibold">{a.title}</h3>
                      <span className="flex items-center gap-2">
                        {a.important ? <Badge tone="warning">Important</Badge> : null}
                        <Badge tone={s.tone}>{s.label}</Badge>
                        <Button size="sm" variant="ghost" onClick={() => void remove(a)}>
                          Remove
                        </Button>
                      </span>
                    </div>
                    <p className="mt-1 whitespace-pre-line text-[15px]">{a.body}</p>
                    <p className="mt-2 text-sm text-muted">
                      From {formatDate(a.startsAt)}
                      {a.endsAt ? ` until ${formatDate(a.endsAt)}` : ''}
                    </p>
                  </Panel>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}

export default function AdminAnnouncementsPage() {
  return (
    <RequirePermission permission="admin.announce">
      <AnnouncementsAdmin />
    </RequirePermission>
  );
}
