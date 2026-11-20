'use client';

/* eslint-disable @next/next/no-img-element */
import {
  proChanges,
  validateCardTheme,
  type CardDesignView,
  type CardTheme,
  type CardThemeSummary,
  type MyThemeView,
  type PublicCardView,
} from '@rnp/shared';
import { Copy, Eye, FolderOpen, Redo2, RotateCcw, Save, Trash2, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PreviewFrame } from '@/components/card/editor/preview-frame';
import { ThemeEditor, type UploadFn } from '@/components/card/editor/theme-editor';
import { useHistory } from '@/components/card/editor/use-history';
import { CATEGORY_LABELS } from '@/components/card/theme-labels';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiRequestError, api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

const AUTOSAVE_MS = 1200;

const upload: UploadFn = async (file) => {
  const form = new FormData();
  form.append('file', file, file.name);
  return api.request<{ url: string; kind: 'image' | 'video' }>(
    'POST',
    '/v1/cards/me/design/uploads',
    {
      form,
    },
  );
};

function planMessage(error: unknown): string {
  if (error instanceof ApiRequestError && error.code === 'PLAN_REQUIRED') {
    const features = (error.details?.features as string[] | undefined) ?? [];
    return `${features.length ? `${features.join(', ')}: ` : ''}these need the Pro plan. Undo them, or ask the team about Pro.`;
  }
  return errorMessage(error);
}

function ThemeSwitcher({
  current,
  pro,
  onPick,
}: {
  current: string;
  pro: boolean;
  onPick: (key: string) => void;
}) {
  const themes = useApi(
    () =>
      api.get<{ items: CardThemeSummary[] }>('/v1/public/card-themes', undefined, { auth: false }),
    [],
  );
  if (themes.error) return <ErrorState error={themes.error} onRetry={() => void themes.reload()} />;
  if (!themes.data) return <LoadingList rows={1} />;
  return (
    <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-6">
      {themes.data.items.map((t) => {
        const locked = t.tier === 'premium' && !pro;
        return (
          <li key={t.key}>
            <button
              type="button"
              aria-pressed={t.key === current}
              onClick={() => onPick(t.key)}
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
              <span className="flex items-center gap-1 truncate px-1.5 py-1 text-xs font-medium">
                {t.name}
                {locked ? <Badge tone="warning">Pro</Badge> : null}
              </span>
              <span className="block px-1.5 pb-1 text-[11px] text-muted">
                {CATEGORY_LABELS[t.category]}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function MyThemes({
  items,
  max,
  onSave,
  onOpen,
  onDuplicate,
  onDelete,
  busy,
}: {
  items: MyThemeView[];
  max: number;
  onSave: (name: string) => Promise<boolean>;
  onOpen: (id: string) => void;
  onDuplicate: (t: MyThemeView) => void;
  onDelete: (id: string) => void;
  busy: boolean;
}) {
  const [name, setName] = useState('');
  return (
    <div className="space-y-3">
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await onSave(name.trim())) setName('');
        }}
      >
        <Input
          aria-label="Name for the saved theme"
          placeholder="Name, e.g. Diwali look"
          value={name}
          minLength={2}
          maxLength={60}
          required
          onChange={(e) => setName(e.target.value)}
        />
        <Button type="submit" variant="outline" disabled={busy || name.trim().length < 2}>
          <Save aria-hidden="true" /> Save as My Theme
        </Button>
      </form>
      <p className="text-sm text-muted">
        {items.length} of {max} saved.
      </p>
      {items.length > 0 ? (
        <ul className="space-y-2">
          {items.map((t) => (
            <li
              key={t.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line px-3 py-2"
            >
              <span>
                <span className="font-medium">{t.name}</span>{' '}
                <span className="text-sm text-muted">based on {t.baseName}</span>
              </span>
              <span className="flex gap-1">
                <Button size="sm" variant="outline" disabled={busy} onClick={() => onOpen(t.id)}>
                  <FolderOpen aria-hidden="true" /> Open
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => onDuplicate(t)}
                  aria-label={`Duplicate ${t.name}`}
                >
                  <Copy aria-hidden="true" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => onDelete(t.id)}
                  aria-label={`Delete ${t.name}`}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Editor({ initial, card }: { initial: CardDesignView; card: PublicCardView }) {
  const [design, setDesign] = useState(initial);
  const history = useHistory<CardTheme>(initial.draft ?? initial.applied);
  const theme = history.value;
  const lastSaved = useRef(JSON.stringify(initial.draft ?? initial.applied));
  const [savedJson, setSavedJson] = useState(() =>
    JSON.stringify(initial.draft ?? initial.applied),
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{
    tone: 'success' | 'danger' | 'warning';
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'edit' | 'preview'>('edit');
  const myThemes = useApi(() => api.get<{ items: MyThemeView[] }>('/v1/cards/me/themes'), []);

  const validation = useMemo(() => validateCardTheme(theme), [theme]);
  const pro = design.plan.pro;
  const needsPro = useMemo(() => {
    if (pro) return [];
    const list = proChanges(design.baseTheme, theme);
    return design.base.tier === 'premium' ? ['Premium themes', ...list] : list;
  }, [pro, design.baseTheme, design.base.tier, theme]);
  const dirty = JSON.stringify(theme) !== JSON.stringify(design.applied);

  const saveDraft = useCallback(async (value: CardTheme): Promise<boolean> => {
    const json = JSON.stringify(value);
    if (json === lastSaved.current) return true;
    setSaving(true);
    try {
      const next = await api.put<CardDesignView>('/v1/cards/me/design/draft', { theme: value });
      lastSaved.current = json;
      setSavedJson(json);
      setDesign(next);
      setSaving(false);
      return true;
    } catch (err) {
      setSaving(false);
      setMessage({ tone: 'danger', text: errorMessage(err) });
      return false;
    }
  }, []);

  // Autosave valid changes.
  useEffect(() => {
    if (!validation.ok || JSON.stringify(theme) === lastSaved.current) return;
    const timer = setTimeout(() => void saveDraft(theme), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [theme, validation.ok, saveDraft]);

  const saveState: 'saved' | 'saving' | 'unsaved' | 'invalid' = !validation.ok
    ? 'invalid'
    : saving
      ? 'saving'
      : JSON.stringify(theme) !== savedJson
        ? 'unsaved'
        : 'saved';

  // Keyboard undo and redo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) history.redo();
        else history.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        history.redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [history]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch (err) {
      setMessage({ tone: 'danger', text: planMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const load = (next: CardDesignView) => {
    setDesign(next);
    const value = next.draft ?? next.applied;
    lastSaved.current = JSON.stringify(value);
    setSavedJson(lastSaved.current);
    history.reset(value);
  };

  const publish = () =>
    run(async () => {
      if (!validation.ok) throw new Error('Fix the problems first');
      if (!(await saveDraft(theme))) return;
      load(await api.post<CardDesignView>('/v1/cards/me/design/apply'));
      setMessage({ tone: 'success', text: 'Published. Visitors now see this design.' });
    });

  const switchTheme = (key: string) =>
    run(async () => {
      if (key === design.base.key) return;
      const customised =
        design.draft !== null ||
        JSON.stringify(design.applied) !== JSON.stringify(design.baseTheme);
      if (
        customised &&
        !window.confirm(
          'Switching theme drops the design changes you made to this one. Your card details stay. Switch?',
        )
      ) {
        return;
      }
      await api.patch('/v1/cards/me', { templateKey: key });
      load(await api.get<CardDesignView>('/v1/cards/me/design'));
    });

  const discard = () =>
    run(async () => {
      load(await api.delete<CardDesignView>('/v1/cards/me/design/draft'));
    });

  const resetToDefault = () => history.set(structuredClone(design.baseTheme));

  const saveMyTheme = async (name: string): Promise<boolean> => {
    let ok = false;
    await run(async () => {
      if (validation.ok) await saveDraft(theme);
      await api.post('/v1/cards/me/themes', { name, from: 'draft' });
      await myThemes.reload();
      setMessage({ tone: 'success', text: `Saved "${name}" to My Themes.` });
      ok = true;
    });
    return ok;
  };

  const editorPane = (
    <div className="space-y-4">
      <Panel className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Theme</h2>
          <span className="text-sm text-muted">
            Switch in one tap. Your card details stay the same.
          </span>
        </div>
        <ThemeSwitcher
          current={design.base.key}
          pro={pro}
          onPick={(key) => void switchTheme(key)}
        />
      </Panel>
      {!validation.ok ? (
        <Alert tone="warning">
          <p className="font-medium">Fix these before the design can be saved:</p>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {validation.errors.slice(0, 6).map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
      <ThemeEditor theme={theme} onChange={history.set} mode="member" pro={pro} onUpload={upload} />
      <Panel className="space-y-3">
        <h2 className="font-semibold">My Themes</h2>
        {myThemes.error ? (
          <ErrorState error={myThemes.error} onRetry={() => void myThemes.reload()} />
        ) : !myThemes.data ? (
          <LoadingList rows={1} />
        ) : (
          <MyThemes
            items={myThemes.data.items}
            max={design.plan.maxMyThemes}
            busy={busy}
            onSave={saveMyTheme}
            onOpen={(id) =>
              void run(async () => {
                load(await api.post<CardDesignView>(`/v1/cards/me/themes/${id}/open`));
              })
            }
            onDuplicate={(t) =>
              void run(async () => {
                await api.post('/v1/cards/me/themes', {
                  name: `${t.name} copy`.slice(0, 60),
                  from: 'my-theme',
                  id: t.id,
                });
                await myThemes.reload();
              })
            }
            onDelete={(id) =>
              void run(async () => {
                if (!window.confirm('Delete this saved theme?')) return;
                await api.delete(`/v1/cards/me/themes/${id}`);
                await myThemes.reload();
              })
            }
          />
        )}
      </Panel>
    </div>
  );

  return (
    <>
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
        <Button size="sm" variant="ghost" onClick={resetToDefault}>
          <RotateCcw aria-hidden="true" /> Theme default
        </Button>
        <span className="text-sm text-muted" role="status" aria-live="polite">
          {saveState === 'saving'
            ? 'Saving draft…'
            : saveState === 'invalid'
              ? 'Not saved: fix the problems'
              : saveState === 'unsaved'
                ? 'Unsaved changes'
                : dirty
                  ? 'Draft saved'
                  : 'Published'}
        </span>
        <span className="ml-auto flex flex-wrap gap-2">
          {design.draft ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void discard()}>
              Discard draft
            </Button>
          ) : null}
          <Button asChild size="sm" variant="outline">
            <Link href="/card-preview?design=draft" target="_blank">
              <Eye aria-hidden="true" /> Full preview
            </Link>
          </Button>
          <Button
            size="sm"
            disabled={busy || !dirty || !validation.ok}
            onClick={() => void publish()}
          >
            Publish design
          </Button>
        </span>
      </div>
      {message ? (
        <Alert tone={message.tone} className="mb-4">
          {message.text}
        </Alert>
      ) : null}
      {needsPro.length > 0 ? (
        <Alert tone="warning" className="mb-4">
          Uses Pro features: {needsPro.join(', ')}. You can preview them; publishing needs Pro.
        </Alert>
      ) : null}

      <div role="tablist" aria-label="Editor view" className="mb-3 flex gap-2 lg:hidden">
        {(['edit', 'preview'] as const).map((t) => (
          <button
            key={t}
            role="tab"
            type="button"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cn(
              'h-9 flex-1 rounded-full border text-sm font-medium',
              tab === t ? 'border-brand bg-brand text-white' : 'border-line bg-surface',
            )}
          >
            {t === 'edit' ? 'Edit' : 'Preview'}
          </button>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className={cn(tab === 'preview' && 'hidden lg:block')}>{editorPane}</div>
        <div
          className={cn('lg:sticky lg:top-16 lg:self-start', tab === 'edit' && 'hidden lg:block')}
        >
          <PreviewFrame view={card} theme={validation.ok ? validation.theme : design.applied} />
        </div>
      </div>
    </>
  );
}

/** The member's live theme editor with phone and desktop preview. */
export default function CardDesignPage() {
  const design = useApi(() => api.get<CardDesignView>('/v1/cards/me/design'), []);
  const preview = useApi(() => api.get<PublicCardView>('/v1/cards/me/preview'), []);

  const header = (
    <PageHeader
      title="Design my card"
      description="Change colours, fonts, layout, background and effects. Changes save as a draft; visitors see them when you publish."
      actions={
        <Button asChild variant="outline">
          <Link href="/card">Card details</Link>
        </Button>
      }
    />
  );
  if (design.error?.status === 404) {
    return (
      <>
        {header}
        <EmptyState
          title="Create your card first"
          action={
            <Button asChild>
              <Link href="/card">Create my card</Link>
            </Button>
          }
        />
      </>
    );
  }
  if (design.error)
    return (
      <>
        {header}
        <ErrorState error={design.error} onRetry={() => void design.reload()} />
      </>
    );
  if (preview.error)
    return (
      <>
        {header}
        <ErrorState error={preview.error} onRetry={() => void preview.reload()} />
      </>
    );
  if (!design.data || !preview.data)
    return (
      <>
        {header}
        <LoadingList rows={4} />
      </>
    );
  return (
    <>
      {header}
      <Editor initial={design.data} card={preview.data} />
    </>
  );
}
