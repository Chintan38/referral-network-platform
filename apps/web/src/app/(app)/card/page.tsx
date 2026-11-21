'use client';

/* eslint-disable @next/next/no-img-element */
import {
  cardContentSchema,
  cardUsernameProblem,
  type CardContent,
  type CardThemeSummary,
  type MyCardView,
} from '@rnp/shared';
import { CreditCard, ExternalLink, Eye, Inbox, Palette, Plus, Trash2, Upload } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent, type ReactNode } from 'react';
import { CATEGORY_LABELS } from '@/components/card/theme-labels';
import { PageHeader } from '@/components/page-header';
import { ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

type UploadResult = { fileId: string; url: string; kind: 'image' | 'document' };

function uploadFile(file: File): Promise<UploadResult> {
  const form = new FormData();
  form.append('file', file, file.name);
  return api.request<UploadResult>('POST', '/v1/cards/me/uploads', { form });
}

/** Turns empty strings into undefined so optional fields validate. */
function clean<T>(value: T): T {
  if (typeof value === 'string') return (value.trim() === '' ? undefined : value) as T;
  if (Array.isArray(value)) return value.map(clean) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clean(v)])) as T;
  }
  return value;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
      {hint ? <p className="text-sm text-muted">{hint}</p> : null}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Panel className="space-y-4">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </Panel>
  );
}

function CreateCard({
  onCreated,
  theme,
}: {
  onCreated: (card: MyCardView) => void;
  theme: string | null;
}) {
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const problem = username ? cardUsernameProblem(username) : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (problem) return;
    setBusy(true);
    setError(null);
    try {
      const available = await api.get<{ available: boolean; problem: string | null }>(
        '/v1/cards/username-available',
        { username },
      );
      if (!available.available) {
        setError(available.problem ?? 'This address is taken');
        return;
      }
      onCreated(
        await api.post<MyCardView>('/v1/cards/me', {
          username,
          ...(theme ? { templateKey: theme } : {}),
        }),
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel className="max-w-xl">
      <form className="space-y-4" onSubmit={(e) => void submit(e)}>
        <h2 className="font-semibold">Create your digital card</h2>
        <p className="text-muted">
          Your card is a web page you can share by link, QR code or WhatsApp. We fill it in from
          your profile; you can change everything afterwards.
        </p>
        <Field label="Card address" hint="3 to 30 lowercase letters, digits or hyphens.">
          <div className="flex items-center gap-2">
            <span className="text-muted">/u/</span>
            <Input
              value={username}
              onChange={(e) => setUsername(e.target.value.toLowerCase())}
              aria-invalid={Boolean(problem)}
              placeholder="your-name"
              required
            />
          </div>
        </Field>
        {problem ? <p className="text-sm text-danger">{problem}</p> : null}
        {theme ? <p className="text-sm text-muted">Theme: {theme}</p> : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Button type="submit" disabled={busy || !username || Boolean(problem)}>
          {busy ? 'Creating…' : 'Create card'}
        </Button>
      </form>
    </Panel>
  );
}

function ImagePicker({
  label,
  fileId,
  files,
  onChange,
  accept = 'image/jpeg,image/png,image/webp',
}: {
  label: string;
  fileId: string | undefined;
  files: Record<string, string>;
  onChange: (result: UploadResult | null) => void;
  accept?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = fileId ? files[fileId] : undefined;
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex flex-wrap items-center gap-3">
        {url && accept.startsWith('image') ? (
          <img src={url} alt="" className="size-16 rounded-md border border-line object-cover" />
        ) : url ? (
          <a className="text-sm underline" href={url} target="_blank" rel="noreferrer">
            Current file
          </a>
        ) : null}
        <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-sm font-medium hover:bg-accent">
          <Upload className="size-4" aria-hidden="true" />
          {busy ? 'Uploading…' : url ? 'Replace' : 'Upload'}
          <input
            type="file"
            accept={accept}
            className="sr-only"
            disabled={busy}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setBusy(true);
              setError(null);
              try {
                onChange(await uploadFile(file));
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>
        {url ? (
          <Button variant="ghost" size="sm" onClick={() => onChange(null)}>
            Remove
          </Button>
        ) : null}
      </div>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
    </div>
  );
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function ListEditor<T>({
  items,
  onChange,
  empty,
  add,
  render,
  max,
  addLabel,
}: {
  items: T[];
  onChange: (items: T[]) => void;
  empty: T;
  add?: () => void;
  render: (item: T, update: (patch: Partial<T>) => void) => ReactNode;
  max: number;
  addLabel: string;
}) {
  return (
    <div className="space-y-3">
      {items.map((item, i) => (
        <div key={i} className="flex gap-2 rounded-md border border-line p-3">
          <div className="flex-1 space-y-2">
            {render(item, (patch) =>
              onChange(items.map((it, j) => (j === i ? { ...it, ...patch } : it))),
            )}
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Remove"
            onClick={() => onChange(items.filter((_, j) => j !== i))}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      ))}
      {items.length < max ? (
        <Button variant="outline" size="sm" onClick={add ?? (() => onChange([...items, empty]))}>
          <Plus aria-hidden="true" /> {addLabel}
        </Button>
      ) : null}
    </div>
  );
}

function ContentEditor({
  card,
  onSaved,
}: {
  card: MyCardView;
  onSaved: (card: MyCardView) => void;
}) {
  const [content, setContent] = useState<CardContent>(card.content);
  const [files, setFiles] = useState<Record<string, string>>(card.files);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const set = (patch: Partial<CardContent>) => setContent((c) => ({ ...c, ...patch }));
  const setContact = (patch: Partial<CardContent['contact']>) =>
    setContent((c) => ({ ...c, contact: { ...c.contact, ...patch } }));
  const remember = (r: UploadResult | null) => {
    if (r) setFiles((f) => ({ ...f, [r.fileId]: r.url }));
    return r?.fileId;
  };

  async function save(event: FormEvent) {
    event.preventDefault();
    setMessage(null);
    const parsed = cardContentSchema.safeParse(clean(content));
    if (!parsed.success) {
      setMessage({
        tone: 'danger',
        text: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('. '),
      });
      return;
    }
    setBusy(true);
    try {
      const saved = await api.patch<MyCardView>('/v1/cards/me', { content: parsed.data });
      onSaved(saved);
      setMessage({ tone: 'success', text: 'Saved.' });
    } catch (err) {
      setMessage({ tone: 'danger', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const text = (key: 'displayName' | 'designation' | 'companyName' | 'tagline') => ({
    value: content[key] ?? '',
    onChange: (e: { target: { value: string } }) => set({ [key]: e.target.value }),
  });

  return (
    <form className="space-y-5" onSubmit={(e) => void save(e)}>
      <Section title="About you">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name">
            <Input maxLength={80} {...text('displayName')} />
          </Field>
          <Field label="Designation">
            <Input maxLength={80} {...text('designation')} />
          </Field>
          <Field label="Company">
            <Input maxLength={100} {...text('companyName')} />
          </Field>
          <Field label="Tagline">
            <Input maxLength={140} {...text('tagline')} />
          </Field>
        </div>
        <Field label="About">
          <Textarea
            maxLength={2000}
            value={content.about ?? ''}
            onChange={(e) => set({ about: e.target.value })}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <ImagePicker
            label="Photo"
            fileId={content.photoFileId}
            files={files}
            onChange={(r) => set({ photoFileId: remember(r) })}
          />
          <ImagePicker
            label="Logo"
            fileId={content.logoFileId}
            files={files}
            onChange={(r) => set({ logoFileId: remember(r) })}
          />
          <ImagePicker
            label="Cover picture"
            fileId={content.coverFileId}
            files={files}
            onChange={(r) => set({ coverFileId: remember(r) })}
          />
        </div>
      </Section>

      <Section title="Contact">
        <p className="text-sm text-muted">
          These details are public on your card. Leave a field empty to hide its button.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phone">
            <Input
              type="tel"
              value={content.contact.phone ?? ''}
              onChange={(e) => setContact({ phone: e.target.value })}
            />
          </Field>
          <Field label="WhatsApp">
            <Input
              type="tel"
              value={content.contact.whatsapp ?? ''}
              onChange={(e) => setContact({ whatsapp: e.target.value })}
            />
          </Field>
          <Field label="Email">
            <Input
              type="email"
              value={content.contact.email ?? ''}
              onChange={(e) => setContact({ email: e.target.value })}
            />
          </Field>
          <Field label="Website" hint="Starts with https://">
            <Input
              type="url"
              value={content.contact.website ?? ''}
              onChange={(e) => setContact({ website: e.target.value })}
            />
          </Field>
          <Field label="Address">
            <Input
              value={content.contact.address ?? ''}
              onChange={(e) => setContact({ address: e.target.value })}
            />
          </Field>
          <Field label="Google Maps link" hint="Optional; otherwise the address is used.">
            <Input
              type="url"
              value={content.contact.mapsUrl ?? ''}
              onChange={(e) => setContact({ mapsUrl: e.target.value })}
            />
          </Field>
        </div>
      </Section>

      <Section title="Services">
        <ListEditor
          items={content.services}
          onChange={(services) => set({ services })}
          empty={{ title: '' }}
          max={30}
          addLabel="Add service"
          render={(s, update) => (
            <>
              <div className="grid gap-2 sm:grid-cols-[1fr_140px]">
                <Input
                  aria-label="Service"
                  placeholder="Service"
                  value={s.title}
                  onChange={(e) => update({ title: e.target.value })}
                />
                <Input
                  aria-label="Price"
                  placeholder="Price (optional)"
                  value={s.price ?? ''}
                  onChange={(e) => update({ price: e.target.value })}
                />
              </div>
              <Input
                aria-label="Description"
                placeholder="Short description (optional)"
                value={s.description ?? ''}
                onChange={(e) => update({ description: e.target.value })}
              />
            </>
          )}
        />
      </Section>

      <Section title="Products and catalogue">
        <ListEditor
          items={content.products}
          onChange={(products) => set({ products })}
          empty={{ title: '' }}
          max={50}
          addLabel="Add product"
          render={(p, update) => (
            <>
              <div className="grid gap-2 sm:grid-cols-[1fr_140px]">
                <Input
                  aria-label="Product"
                  placeholder="Product"
                  value={p.title}
                  onChange={(e) => update({ title: e.target.value })}
                />
                <Input
                  aria-label="Price"
                  placeholder="Price (optional)"
                  value={p.price ?? ''}
                  onChange={(e) => update({ price: e.target.value })}
                />
              </div>
              <Input
                aria-label="Description"
                placeholder="Short description (optional)"
                value={p.description ?? ''}
                onChange={(e) => update({ description: e.target.value })}
              />
              <Input
                aria-label="Link"
                type="url"
                placeholder="https:// link (optional)"
                value={p.link ?? ''}
                onChange={(e) => update({ link: e.target.value })}
              />
              <ImagePicker
                label="Picture"
                fileId={p.imageFileId}
                files={files}
                onChange={(r) => update({ imageFileId: remember(r) })}
              />
            </>
          )}
        />
        <ImagePicker
          label="Catalogue (PDF, up to 10 MB)"
          accept="application/pdf"
          fileId={content.catalogFileId}
          files={files}
          onChange={(r) => set({ catalogFileId: remember(r) })}
        />
      </Section>

      <Section title="Gallery and video">
        <div className="flex flex-wrap gap-3">
          {content.gallery.map((g, i) => (
            <div key={g.fileId} className="w-28 space-y-1">
              <img
                src={files[g.fileId]}
                alt=""
                className="aspect-square w-full rounded-md border border-line object-cover"
              />
              <Input
                aria-label={`Caption ${i + 1}`}
                placeholder="Caption"
                className="h-8 text-sm"
                value={g.caption ?? ''}
                onChange={(e) =>
                  set({
                    gallery: content.gallery.map((x, j) =>
                      j === i ? { ...x, caption: e.target.value } : x,
                    ),
                  })
                }
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => set({ gallery: content.gallery.filter((_, j) => j !== i) })}
              >
                Remove
              </Button>
            </div>
          ))}
        </div>
        {content.gallery.length < 30 ? (
          <ImagePicker
            label="Add a picture"
            fileId={undefined}
            files={files}
            onChange={(r) => {
              const id = remember(r);
              if (id) set({ gallery: [...content.gallery, { fileId: id }] });
            }}
          />
        ) : null}
        <Field label="Video link" hint="YouTube, Vimeo or an https .mp4 file.">
          <Input
            type="url"
            value={content.videoUrl ?? ''}
            onChange={(e) => set({ videoUrl: e.target.value })}
          />
        </Field>
      </Section>

      <Section title="Social links">
        <ListEditor
          items={content.social}
          onChange={(social) => set({ social })}
          empty={{ label: '', url: '' }}
          max={12}
          addLabel="Add link"
          render={(s, update) => (
            <div className="grid gap-2 sm:grid-cols-[160px_1fr]">
              <Input
                aria-label="Label"
                placeholder="LinkedIn"
                value={s.label}
                onChange={(e) => update({ label: e.target.value })}
              />
              <Input
                aria-label="Address"
                type="url"
                placeholder="https://"
                value={s.url}
                onChange={(e) => update({ url: e.target.value })}
              />
            </div>
          )}
        />
      </Section>

      <Section title="Payments">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="UPI ID" hint="Shown with a UPI QR code.">
            <Input
              placeholder="name@bank"
              value={content.payment.upiId ?? ''}
              onChange={(e) => set({ payment: { ...content.payment, upiId: e.target.value } })}
            />
          </Field>
          <Field label="Payee name">
            <Input
              value={content.payment.payeeName ?? ''}
              onChange={(e) => set({ payment: { ...content.payment, payeeName: e.target.value } })}
            />
          </Field>
        </div>
        <div className="flex items-center gap-3">
          <Switch
            id="bank"
            checked={Boolean(content.payment.bank)}
            onCheckedChange={(on) =>
              set({
                payment: {
                  ...content.payment,
                  bank: on
                    ? { accountName: '', accountNumber: '', ifsc: '', bankName: '' }
                    : undefined,
                },
              })
            }
          />
          <Label htmlFor="bank">Show bank account details</Label>
        </div>
        {content.payment.bank ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {(
              [
                ['accountName', 'Account name'],
                ['accountNumber', 'Account number'],
                ['ifsc', 'IFSC'],
                ['bankName', 'Bank'],
              ] as const
            ).map(([key, label]) => (
              <Field key={key} label={label}>
                <Input
                  value={content.payment.bank![key]}
                  onChange={(e) =>
                    set({
                      payment: {
                        ...content.payment,
                        bank: {
                          ...content.payment.bank!,
                          [key]: key === 'ifsc' ? e.target.value.toUpperCase() : e.target.value,
                        },
                      },
                    })
                  }
                />
              </Field>
            ))}
          </div>
        ) : null}
      </Section>

      <Section title="Messages and bookings">
        <div className="flex items-center gap-3">
          <Switch
            id="leads"
            checked={content.leadForm.enabled}
            onCheckedChange={(enabled) => set({ leadForm: { enabled } })}
          />
          <Label htmlFor="leads">Visitors can send me a message</Label>
        </div>
        <div className="flex items-center gap-3">
          <Switch
            id="appt"
            checked={content.appointment.enabled}
            onCheckedChange={(enabled) => set({ appointment: { ...content.appointment, enabled } })}
          />
          <Label htmlFor="appt">Visitors can request a meeting</Label>
        </div>
        {content.appointment.enabled ? (
          <div className="space-y-3">
            <div role="group" aria-label="Working days" className="flex flex-wrap gap-2">
              {DAYS.map((d, i) => {
                const on = content.appointment.days.includes(i);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    className={cn(
                      'h-9 rounded-full border px-3 text-sm',
                      on ? 'border-brand bg-brand text-white' : 'border-line bg-surface',
                    )}
                    onClick={() =>
                      set({
                        appointment: {
                          ...content.appointment,
                          days: on
                            ? content.appointment.days.filter((x) => x !== i)
                            : [...content.appointment.days, i].sort(),
                        },
                      })
                    }
                  >
                    {d}
                  </button>
                );
              })}
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="From (IST)">
                <Input
                  type="time"
                  value={content.appointment.start}
                  onChange={(e) =>
                    set({ appointment: { ...content.appointment, start: e.target.value } })
                  }
                />
              </Field>
              <Field label="Until (IST)">
                <Input
                  type="time"
                  value={content.appointment.end}
                  onChange={(e) =>
                    set({ appointment: { ...content.appointment, end: e.target.value } })
                  }
                />
              </Field>
              <Field label="Meeting length (minutes)">
                <Input
                  type="number"
                  min={15}
                  max={240}
                  step={15}
                  value={content.appointment.slotMinutes}
                  onChange={(e) =>
                    set({
                      appointment: {
                        ...content.appointment,
                        slotMinutes: Number(e.target.value) || 30,
                      },
                    })
                  }
                />
              </Field>
            </div>
          </div>
        ) : null}
      </Section>

      <Section title="Show on the card">
        {(
          [
            ['badges', 'Verified group memberships'],
            ['level', 'Points level'],
            ['testimonials', 'Approved testimonials'],
          ] as const
        ).map(([key, label]) => (
          <div key={key} className="flex items-center gap-3">
            <Switch
              id={`show-${key}`}
              checked={content.show[key]}
              onCheckedChange={(on) => set({ show: { ...content.show, [key]: on } })}
            />
            <Label htmlFor={`show-${key}`}>{label}</Label>
          </div>
        ))}
      </Section>

      <Section title="Visit counting">
        <p className="text-sm text-muted">
          Visits and taps are counted without identifying anyone, for your dashboard.
        </p>
        <div className="flex items-center gap-3">
          <Switch
            id="privacy-analytics"
            checked={content.privacy.analytics}
            onCheckedChange={(on) => set({ privacy: { ...content.privacy, analytics: on } })}
          />
          <Label htmlFor="privacy-analytics">Count visits to my card</Label>
        </div>
        <div className="flex items-center gap-3">
          <Switch
            id="privacy-visitor-opt-out"
            checked={content.privacy.visitorOptOut}
            disabled={!content.privacy.analytics}
            onCheckedChange={(on) => set({ privacy: { ...content.privacy, visitorOptOut: on } })}
          />
          <Label htmlFor="privacy-visitor-opt-out">Let visitors choose not to be counted</Label>
        </div>
      </Section>

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-3 border-t border-line bg-paper/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-[var(--radius-panel)] sm:border">
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save card'}
        </Button>
        {message ? (
          <span
            role={message.tone === 'danger' ? 'alert' : 'status'}
            className={message.tone === 'danger' ? 'text-sm text-danger' : 'text-sm text-success'}
          >
            {message.text}
          </span>
        ) : null}
      </div>
    </form>
  );
}

function ThemePicker({
  current,
  onPick,
}: {
  current: string;
  onPick: (key: string) => Promise<void>;
}) {
  const themes = useApi(
    () =>
      api.get<{ items: CardThemeSummary[] }>('/v1/public/card-themes', undefined, { auth: false }),
    [],
  );
  const [busy, setBusy] = useState<string | null>(null);
  if (themes.error) return <ErrorState error={themes.error} onRetry={() => void themes.reload()} />;
  if (!themes.data) return <LoadingList rows={1} />;
  return (
    <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
      {themes.data.items.map((t) => (
        <li key={t.key}>
          <button
            type="button"
            aria-pressed={t.key === current}
            disabled={busy !== null}
            onClick={async () => {
              setBusy(t.key);
              try {
                await onPick(t.key);
              } finally {
                setBusy(null);
              }
            }}
            className={cn(
              'block w-full overflow-hidden rounded-md border-2 bg-surface text-left',
              t.key === current ? 'border-brand' : 'border-transparent hover:border-line',
            )}
          >
            <img
              src={t.previewUrl}
              alt=""
              loading="lazy"
              className="aspect-[9/16] w-full object-cover"
            />
            <span className="block truncate px-2 py-1 text-xs font-medium">
              {busy === t.key ? 'Applying…' : t.name}
            </span>
            <span className="block px-2 pb-1.5 text-[11px] text-muted">
              {CATEGORY_LABELS[t.category]}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function MyCard() {
  const params = useSearchParams();
  const requestedTheme = params.get('theme');
  const loaded = useApi(() => api.get<{ card: MyCardView | null }>('/v1/cards/me'), []);
  // The latest card from a save; until then, the loaded one.
  const [saved, setCard] = useState<MyCardView | null>(null);
  const card = saved ?? loaded.data?.card ?? null;
  const [error, setError] = useState<string | null>(null);
  const [editorKey, setEditorKey] = useState(0);

  async function patch(body: Record<string, unknown>) {
    setError(null);
    try {
      setCard(await api.patch<MyCardView>('/v1/cards/me', body));
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (loaded.error) return <ErrorState error={loaded.error} onRetry={() => void loaded.reload()} />;
  if (!loaded.data) return <LoadingList rows={3} />;
  if (!card) {
    return (
      <CreateCard
        theme={requestedTheme}
        onCreated={(c) => {
          setCard(c);
          setEditorKey((k) => k + 1);
        }}
      />
    );
  }

  const published = card.status === 'PUBLISHED';
  return (
    <div className="space-y-6">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Panel className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 font-medium">
            /u/{card.username}
            <Badge tone={published ? 'success' : 'warning'}>
              {published ? 'Published' : 'Draft'}
            </Badge>
          </p>
          <p className="text-sm text-muted">
            {published
              ? 'Anyone with the link or QR code can open your card.'
              : 'Only you can see your card until you publish it.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/card-preview">
              <Eye aria-hidden="true" /> Preview
            </Link>
          </Button>
          {published ? (
            <Button asChild variant="outline" size="sm">
              <a href={`/u/${card.username}`} target="_blank" rel="noreferrer">
                <ExternalLink aria-hidden="true" /> Open card
              </a>
            </Button>
          ) : null}
          <Button asChild variant="outline" size="sm">
            <Link href="/card/inbox">
              <Inbox aria-hidden="true" /> Messages and bookings
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/card/design">
              <Palette aria-hidden="true" /> Design editor
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/card/orders">
              <CreditCard aria-hidden="true" /> NFC cards
            </Link>
          </Button>
          <Button
            size="sm"
            variant={published ? 'outline' : 'default'}
            onClick={() => void patch({ status: published ? 'DRAFT' : 'PUBLISHED' })}
          >
            {published ? 'Unpublish' : 'Publish'}
          </Button>
        </div>
      </Panel>

      {requestedTheme && requestedTheme !== card.templateKey ? (
        <Alert className="flex flex-wrap items-center justify-between gap-3">
          <span>Switch your card to the theme you picked? Your details stay the same.</span>
          <Button size="sm" onClick={() => void patch({ templateKey: requestedTheme })}>
            Use this theme
          </Button>
        </Alert>
      ) : null}

      <Panel className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Theme</h2>
          <Link href="/themes" className="text-sm underline">
            See full demos
          </Link>
        </div>
        <ThemePicker current={card.templateKey} onPick={(key) => patch({ templateKey: key })} />
      </Panel>

      <ContentEditor key={editorKey} card={card} onSaved={setCard} />
    </div>
  );
}

/** The member's digital card: address, theme, content and publishing. */
export default function MyCardPage() {
  return (
    <>
      <PageHeader
        title="My digital card"
        description="A shareable visiting card with your contact buttons, services, gallery, payments and booking."
      />
      <Suspense fallback={<LoadingList rows={3} />}>
        <MyCard />
      </Suspense>
    </>
  );
}
