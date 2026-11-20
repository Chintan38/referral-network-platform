'use client';

/* eslint-disable @next/next/no-img-element */
import type { AdminCardThemeDetail, AdminCardThemeView } from '@rnp/shared';
import { FileUp, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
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
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';

function slug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function ThemesAdmin() {
  const router = useRouter();
  const themes = useApi(
    () => api.get<{ items: AdminCardThemeView[] }>('/v1/admin/card-themes'),
    [],
  );
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [fromKey, setFromKey] = useState('classic');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await api.post<AdminCardThemeDetail>('/v1/admin/card-themes', {
        key: key || slug(name),
        name: name.trim(),
        fromKey,
      });
      router.push(`/admin/card-themes/${created.key}`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function importFile(file: File) {
    setBusy(true);
    setError(null);
    try {
      const json = JSON.parse(await file.text()) as Record<string, unknown>;
      const imported = await api.post<AdminCardThemeDetail>('/v1/admin/card-themes/import', {
        file: json,
      });
      router.push(`/admin/card-themes/${imported.key}`);
    } catch (err) {
      setError(err instanceof SyntaxError ? 'The file is not valid JSON' : errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Card themes"
        description="Build, edit and publish card themes. Changes go live without a deployment; every save keeps the previous version."
        actions={
          <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border border-line bg-surface px-4 text-[15px] font-medium hover:bg-accent">
            <FileUp className="size-4" aria-hidden="true" />
            Import JSON
            <input
              type="file"
              accept="application/json,.json"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void importFile(file);
              }}
            />
          </label>
        }
      />
      {error ? (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      ) : null}
      <Panel className="mb-6">
        <form
          className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end"
          onSubmit={(e) => void create(e)}
        >
          <div className="space-y-1.5">
            <Label htmlFor="theme-name">New theme name</Label>
            <Input
              id="theme-name"
              value={name}
              required
              minLength={2}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="theme-key">Key</Label>
            <Input
              id="theme-key"
              placeholder={slug(name) || 'jewellery-gold'}
              value={key}
              onChange={(e) => setKey(e.target.value.toLowerCase())}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="theme-from">Start from</Label>
            <Select id="theme-from" value={fromKey} onChange={(e) => setFromKey(e.target.value)}>
              {(themes.data?.items ?? []).map((t) => (
                <option key={t.key} value={t.key}>
                  {t.name}
                </option>
              ))}
            </Select>
          </div>
          <Button type="submit" disabled={busy || name.trim().length < 2}>
            <Plus aria-hidden="true" /> Create
          </Button>
        </form>
      </Panel>
      {themes.error ? (
        <ErrorState error={themes.error} onRetry={() => void themes.reload()} />
      ) : !themes.data ? (
        <LoadingList rows={4} />
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-line bg-surface">
          <table className="w-full text-left text-[15px]">
            <thead className="border-b border-line text-sm text-muted">
              <tr>
                <th className="px-3 py-2 font-medium">Theme</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Version</th>
                <th className="px-3 py-2 text-right font-medium">Cards</th>
                <th className="px-3 py-2 text-right font-medium">Published</th>
                <th className="px-3 py-2 text-right font-medium">Customised</th>
                <th className="px-3 py-2 text-right font-medium">My Themes</th>
              </tr>
            </thead>
            <tbody>
              {themes.data.items.map((t) => (
                <tr key={t.key} className="border-b border-line last:border-0">
                  <td className="px-3 py-2">
                    <Link href={`/admin/card-themes/${t.key}`} className="flex items-center gap-3">
                      <img
                        src={t.previewUrl}
                        alt=""
                        loading="lazy"
                        className="h-14 w-8 rounded object-cover"
                      />
                      <span>
                        <span className="font-medium underline-offset-2 hover:underline">
                          {t.name}
                        </span>
                        <span className="block text-sm text-muted">
                          {CATEGORY_LABELS[t.category]} · {t.key}
                        </span>
                      </span>
                    </Link>
                  </td>
                  <td className="px-3 py-2">
                    <span className="flex flex-wrap gap-1">
                      <Badge tone={t.status === 'PUBLISHED' ? 'success' : 'neutral'}>
                        {t.status === 'PUBLISHED' ? 'Published' : 'Draft'}
                      </Badge>
                      {t.tier === 'premium' ? <Badge tone="warning">Premium</Badge> : null}
                      {t.featured ? <Badge tone="brand">Featured</Badge> : null}
                    </span>
                  </td>
                  <td className="px-3 py-2 tabular-nums">{t.version}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{t.usage.cards}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{t.usage.published}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{t.usage.customised}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{t.usage.myThemes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export default function AdminCardThemesPage() {
  return (
    <RequirePermission permission="cards.themes.manage">
      <ThemesAdmin />
    </RequirePermission>
  );
}
