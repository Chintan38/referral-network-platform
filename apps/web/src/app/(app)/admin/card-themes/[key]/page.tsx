'use client';

import {
  CARD_THEME_CATEGORIES,
  CARD_THEME_SCHEMA_VERSION,
  cardContentSchema,
  validateCardTheme,
  type AdminCardThemeDetail,
  type CardTheme,
  type PublicCardView,
} from '@rnp/shared';
import { Download, Redo2, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { PreviewFrame } from '@/components/card/editor/preview-frame';
import { ThemeEditor } from '@/components/card/editor/theme-editor';
import { useHistory } from '@/components/card/editor/use-history';
import { CATEGORY_LABELS } from '@/components/card/theme-labels';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

const DEMO_OWNER: PublicCardView['owner'] = {
  badges: [
    {
      groupId: 'demo',
      groupName: 'BNI',
      logoUrl: null,
      cityName: 'Vadodara',
      chapterName: 'Titans',
      verified: true,
    },
  ],
  level: 'GOLD',
  points: 420,
  verified: true,
  rating: { count: 18, average: 4.9 },
  testimonials: [
    { rating: 5, text: 'Prompt, professional and always helpful.', author: 'Meena Iyer' },
  ],
};

function download(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function Builder({ initial }: { initial: AdminCardThemeDetail }) {
  const [detail, setDetail] = useState(initial);
  const history = useHistory<CardTheme>(initial.theme);
  const theme = history.value;
  const [demoText, setDemoText] = useState(JSON.stringify(initial.demo, null, 2));
  const [jsonText, setJsonText] = useState<string | null>(null);
  const [tab, setTab] = useState<'visual' | 'json' | 'demo'>('visual');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const validation = useMemo(() => validateCardTheme(theme), [theme]);
  const demo = useMemo(() => {
    try {
      return cardContentSchema.safeParse(JSON.parse(demoText));
    } catch {
      return null;
    }
  }, [demoText]);
  const dirty =
    JSON.stringify(theme) !== JSON.stringify(detail.theme) ||
    demoText !== JSON.stringify(detail.demo, null, 2);

  const previewView: PublicCardView | null = demo?.success
    ? {
        username: `demo-${detail.key}`,
        url: `/themes/${detail.key}`,
        content: demo.data,
        files: detail.files,
        theme,
        owner: DEMO_OWNER,
        demo: true,
      }
    : null;

  const setMeta = (change: (m: CardTheme['meta']) => void) => {
    const next = structuredClone(theme);
    change(next.meta);
    history.set(next);
  };

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch (err) {
      setMessage({ tone: 'danger', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const load = (next: AdminCardThemeDetail) => {
    setDetail(next);
    history.reset(next.theme);
    setDemoText(JSON.stringify(next.demo, null, 2));
    setJsonText(null);
  };

  const save = () =>
    run(async () => {
      if (!validation.ok) throw new Error('Fix the theme problems first');
      if (!demo?.success) throw new Error('The demo content is not valid');
      load(
        await api.put<AdminCardThemeDetail>(`/v1/admin/card-themes/${detail.key}`, {
          theme,
          demo: demo.data,
        }),
      );
      setMessage({ tone: 'success', text: 'Saved as a new version.' });
    });

  const setState = (body: Record<string, unknown>, done: string) =>
    run(async () => {
      const next = await api.patch<AdminCardThemeDetail>(
        `/v1/admin/card-themes/${detail.key}`,
        body,
      );
      setDetail(next);
      setMessage({ tone: 'success', text: done });
    });

  return (
    <>
      <PageHeader
        title={detail.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={detail.status === 'PUBLISHED' ? 'success' : 'neutral'}>
              {detail.status === 'PUBLISHED' ? 'Published' : 'Draft'}
            </Badge>
            <span>
              {detail.key} · version {detail.version} · used by {detail.usage.cards} cards (
              {detail.usage.published} published, {detail.usage.customised} customised),{' '}
              {detail.usage.myThemes} My Themes
            </span>
          </span>
        }
        actions={
          <Button asChild variant="outline">
            <Link href="/admin/card-themes">All themes</Link>
          </Button>
        }
      />
      <div className="sticky top-0 z-20 -mx-4 mb-4 flex flex-wrap items-center gap-2 border-b border-line bg-paper/95 px-4 py-2 backdrop-blur sm:mx-0 sm:rounded-[var(--radius-panel)] sm:border">
        <Button
          size="sm"
          variant="ghost"
          onClick={history.undo}
          disabled={!history.canUndo}
          aria-label="Undo"
        >
          <Undo2 aria-hidden="true" />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={history.redo}
          disabled={!history.canRedo}
          aria-label="Redo"
        >
          <Redo2 aria-hidden="true" />
        </Button>
        <span className="text-sm text-muted">{dirty ? 'Unsaved changes' : 'Saved'}</span>
        <span className="ml-auto flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              download(`${detail.key}.theme.json`, {
                schemaVersion: CARD_THEME_SCHEMA_VERSION,
                theme,
                demo: demo?.success ? demo.data : detail.demo,
              })
            }
          >
            <Download aria-hidden="true" /> Export JSON
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              void setState(
                { status: detail.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED' },
                detail.status === 'PUBLISHED' ? 'Unpublished.' : 'Published.',
              )
            }
          >
            {detail.status === 'PUBLISHED' ? 'Unpublish' : 'Publish'}
          </Button>
          <Button size="sm" disabled={busy || !dirty || !validation.ok} onClick={() => void save()}>
            Save version
          </Button>
        </span>
      </div>
      {message ? (
        <Alert tone={message.tone} className="mb-4">
          {message.text}
        </Alert>
      ) : null}
      {!validation.ok ? (
        <Alert tone="warning" className="mb-4">
          <p className="font-medium">The theme is not valid yet:</p>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {validation.errors.slice(0, 8).map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <Panel className="space-y-4">
            <h2 className="font-semibold">Catalogue details</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="meta-name">Name</Label>
                <Input
                  id="meta-name"
                  value={theme.meta.name}
                  onChange={(e) => setMeta((m) => void (m.name = e.target.value))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="meta-category">Category</Label>
                <Select
                  id="meta-category"
                  value={theme.meta.category}
                  onChange={(e) => setMeta((m) => void (m.category = e.target.value as never))}
                >
                  {CARD_THEME_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="meta-tags">Tags</Label>
                <Input
                  id="meta-tags"
                  placeholder="gold, jewellery"
                  value={theme.meta.tags.join(', ')}
                  onChange={(e) =>
                    setMeta(
                      (m) =>
                        void (m.tags = e.target.value
                          .split(',')
                          .map((t) => t.trim())
                          .filter(Boolean)),
                    )
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="meta-tier">Plan</Label>
                <Select
                  id="meta-tier"
                  value={theme.meta.tier}
                  onChange={(e) => setMeta((m) => void (m.tier = e.target.value as never))}
                >
                  <option value="free">Free</option>
                  <option value="premium">Premium (Pro)</option>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="meta-version">Version</Label>
                <Input
                  id="meta-version"
                  value={theme.meta.version}
                  onChange={(e) => setMeta((m) => void (m.version = e.target.value))}
                />
                <p className="text-xs text-muted">Raised automatically on save if you leave it.</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="meta-order">Order in the gallery</Label>
                <Input
                  id="meta-order"
                  type="number"
                  defaultValue={detail.sortOrder}
                  onBlur={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isInteger(v) && v !== detail.sortOrder)
                      void setState({ sortOrder: v }, 'Order saved.');
                  }}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="meta-description">Description</Label>
              <Textarea
                id="meta-description"
                maxLength={300}
                value={theme.meta.description ?? ''}
                onChange={(e) => setMeta((m) => void (m.description = e.target.value || undefined))}
              />
            </div>
            <div className="flex items-center gap-3">
              <Switch
                id="featured"
                checked={detail.featured}
                disabled={busy}
                onCheckedChange={(on) =>
                  void setState({ featured: on }, on ? 'Featured.' : 'No longer featured.')
                }
              />
              <Label htmlFor="featured">Feature in the gallery</Label>
            </div>
          </Panel>

          <div role="tablist" aria-label="Editor" className="flex gap-2">
            {(
              [
                ['visual', 'Visual editor'],
                ['json', 'Theme JSON'],
                ['demo', 'Demo content'],
              ] as const
            ).map(([id, text]) => (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={tab === id}
                onClick={() => {
                  setTab(id);
                  if (id === 'json') setJsonText(JSON.stringify(theme, null, 2));
                }}
                className={cn(
                  'h-9 rounded-full border px-4 text-sm font-medium',
                  tab === id ? 'border-brand bg-brand text-white' : 'border-line bg-surface',
                )}
              >
                {text}
              </button>
            ))}
          </div>

          {tab === 'visual' ? (
            <ThemeEditor theme={theme} onChange={history.set} mode="admin" pro />
          ) : tab === 'json' ? (
            <Panel className="space-y-3">
              <Textarea
                aria-label="Theme JSON"
                className="min-h-[480px] font-mono text-xs"
                value={jsonText ?? ''}
                onChange={(e) => setJsonText(e.target.value)}
              />
              <Button
                variant="outline"
                onClick={() => {
                  try {
                    const parsed = JSON.parse(jsonText ?? '') as CardTheme;
                    const result = validateCardTheme(parsed);
                    history.set(parsed);
                    setMessage(
                      result.ok
                        ? { tone: 'success', text: 'JSON applied. It is valid.' }
                        : {
                            tone: 'danger',
                            text: `JSON applied with problems: ${result.errors.slice(0, 3).join('; ')}`,
                          },
                    );
                  } catch {
                    setMessage({ tone: 'danger', text: 'This is not valid JSON.' });
                  }
                }}
              >
                Validate and apply JSON
              </Button>
            </Panel>
          ) : (
            <Panel className="space-y-3">
              <p className="text-sm text-muted">
                Sample card shown in previews. Pictures use the fixed demo ids.
              </p>
              <Textarea
                aria-label="Demo content JSON"
                className="min-h-[480px] font-mono text-xs"
                value={demoText}
                onChange={(e) => setDemoText(e.target.value)}
              />
              {demo === null ? (
                <p className="text-sm text-danger">Not valid JSON.</p>
              ) : !demo.success ? (
                <p className="text-sm text-danger">
                  {demo.error.issues
                    .slice(0, 3)
                    .map((i) => `${i.path.join('.')}: ${i.message}`)
                    .join('; ')}
                </p>
              ) : null}
            </Panel>
          )}

          <Panel className="space-y-3">
            <h2 className="font-semibold">Versions</h2>
            {detail.versions.length === 0 ? (
              <p className="text-sm text-muted">No earlier versions yet.</p>
            ) : (
              <ul className="space-y-2">
                {detail.versions.map((v) => (
                  <li key={v.id} className="flex items-center justify-between gap-2 text-sm">
                    <span>
                      {v.version}{' '}
                      <span className="text-muted">
                        saved over on{' '}
                        {new Date(v.createdAt).toLocaleString('en-IN', {
                          timeZone: 'Asia/Kolkata',
                        })}
                      </span>
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          if (
                            !window.confirm(
                              `Restore version ${v.version}? It is saved as a new version.`,
                            )
                          )
                            return;
                          load(
                            await api.post<AdminCardThemeDetail>(
                              `/v1/admin/card-themes/${detail.key}/versions/${v.id}/restore`,
                            ),
                          );
                          setMessage({ tone: 'success', text: `Restored ${v.version}.` });
                        })
                      }
                    >
                      Restore
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
        <div className="lg:sticky lg:top-16 lg:self-start">
          {previewView ? (
            <PreviewFrame
              view={previewView}
              theme={validation.ok ? validation.theme : detail.theme}
            />
          ) : (
            <Alert tone="warning">Fix the demo content to see the preview.</Alert>
          )}
        </div>
      </div>
    </>
  );
}

function BuilderPage() {
  const { key } = useParams<{ key: string }>();
  const detail = useApi(
    () => api.get<AdminCardThemeDetail>(`/v1/admin/card-themes/${encodeURIComponent(key)}`),
    [key],
  );
  if (detail.error) return <ErrorState error={detail.error} onRetry={() => void detail.reload()} />;
  if (!detail.data) return <LoadingList rows={4} />;
  return <Builder key={detail.data.key} initial={detail.data} />;
}

export default function AdminCardThemePage() {
  return (
    <RequirePermission permission="cards.themes.manage">
      <BuilderPage />
    </RequirePermission>
  );
}
