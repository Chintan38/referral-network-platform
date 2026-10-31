'use client';

import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api-client';
import type { MessageTemplateItem } from '@/lib/types';
import { errorMessage, useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

const CHANNEL_LABEL: Record<string, string> = {
  EMAIL: 'Email',
  IN_APP: 'In-app',
  SMS: 'SMS',
  WHATSAPP: 'WhatsApp',
};

function TemplateEditor({
  template,
  onSaved,
}: {
  template: MessageTemplateItem;
  onSaved: () => void;
}) {
  const [subject, setSubject] = useState(template.subject ?? '');
  const [bodyText, setBodyText] = useState(template.bodyText);
  const [bodyHtml, setBodyHtml] = useState(template.bodyHtml ?? '');
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  async function save() {
    setMessage(null);
    try {
      await api.put(`/v1/admin/message-templates/${template.id}`, {
        subject: subject || null,
        bodyText,
        bodyHtml: bodyHtml || null,
      });
      setMessage({ tone: 'success', text: 'Template saved.' });
      onSaved();
    } catch (error) {
      setMessage({ tone: 'danger', text: errorMessage(error) });
    }
  }

  async function reset() {
    setMessage(null);
    try {
      const restored = await api.post<MessageTemplateItem>(
        `/v1/admin/message-templates/${template.id}/reset`,
      );
      setSubject(restored.subject ?? '');
      setBodyText(restored.bodyText);
      setBodyHtml(restored.bodyHtml ?? '');
      setMessage({ tone: 'success', text: 'Default text restored.' });
      onSaved();
    } catch (error) {
      setMessage({ tone: 'danger', text: errorMessage(error) });
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Variables you can use:{' '}
        {template.variables.map((v) => (
          <code key={v} className="mr-1.5 rounded bg-line/60 px-1">{`{{${v}}}`}</code>
        ))}
      </p>
      {template.channel === 'EMAIL' || template.channel === 'IN_APP' ? (
        <div className="space-y-1.5">
          <Label htmlFor="tpl-subject">{template.channel === 'EMAIL' ? 'Subject' : 'Title'}</Label>
          <Input id="tpl-subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
        </div>
      ) : null}
      <div className="space-y-1.5">
        <Label htmlFor="tpl-text">Text</Label>
        <Textarea
          id="tpl-text"
          rows={7}
          value={bodyText}
          onChange={(e) => setBodyText(e.target.value)}
        />
      </div>
      {template.channel === 'EMAIL' ? (
        <div className="space-y-1.5">
          <Label htmlFor="tpl-html">HTML (optional)</Label>
          <Textarea
            id="tpl-html"
            rows={7}
            className="font-mono text-sm"
            value={bodyHtml}
            onChange={(e) => setBodyHtml(e.target.value)}
          />
        </div>
      ) : null}
      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      <div className="flex gap-2">
        <Button onClick={() => void save()}>Save template</Button>
        {template.isCustomized ? (
          <Button variant="outline" onClick={() => void reset()}>
            Restore default
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function TemplatesAdmin() {
  const { data, error, reload } = useApi(
    () => api.get<{ items: MessageTemplateItem[] }>('/v1/admin/message-templates'),
    [],
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = data?.items.find((t) => t.id === selectedId) ?? data?.items[0] ?? null;

  return (
    <>
      <PageHeader
        title="Message templates"
        description="Emails and in-app messages sent by the platform."
      />
      {error ? <Alert tone="danger">{errorMessage(error)}</Alert> : null}
      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        <ul className="divide-y divide-line self-start rounded-[var(--radius-panel)] border border-line bg-surface">
          {data?.items.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => setSelectedId(t.id)}
                aria-current={selected?.id === t.id ? 'true' : undefined}
                className={cn(
                  'w-full px-4 py-3 text-left hover:bg-accent',
                  selected?.id === t.id && 'bg-brand/8',
                )}
              >
                <span className="block font-medium">{t.key}</span>
                <span className="text-sm text-muted">
                  {CHANNEL_LABEL[t.channel] ?? t.channel}, {t.locale}
                </span>{' '}
                {t.isCustomized ? <Badge tone="brand">Edited</Badge> : null}
              </button>
            </li>
          ))}
        </ul>
        {selected ? (
          <section
            className="rounded-[var(--radius-panel)] border border-line bg-surface p-5"
            aria-label="Edit template"
          >
            <TemplateEditor
              key={`${selected.id}-${selected.updatedAt}`}
              template={selected}
              onSaved={() => void reload()}
            />
          </section>
        ) : null}
      </div>
    </>
  );
}

export default function TemplatesPage() {
  return (
    <RequirePermission permission="template.manage">
      <TemplatesAdmin />
    </RequirePermission>
  );
}
