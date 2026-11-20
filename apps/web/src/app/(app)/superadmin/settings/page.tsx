'use client';

import { useMemo, useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { SettingField } from '@/components/settings-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import { changedValues, initialDraft, type DraftValue } from '@/lib/settings-draft';
import type { AdminSetting, AdminSettingsGroup } from '@/lib/types';
import { errorMessage, useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

function ModuleSettings({
  group,
  editable,
  onSaved,
}: {
  group: AdminSettingsGroup;
  editable: boolean;
  onSaved: (groups: AdminSettingsGroup[]) => void;
}) {
  const [draft, setDraft] = useState(() => initialDraft([group]));
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const changes = changedValues([group], draft);
  const sections = useMemo(() => {
    const map = new Map<string, AdminSetting[]>();
    for (const setting of group.settings)
      map.set(setting.group, [...(map.get(setting.group) ?? []), setting]);
    return [...map.entries()];
  }, [group]);

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      const res = await api.patch<{ groups: AdminSettingsGroup[] }>('/v1/admin/settings', {
        values: changes,
      });
      const updated = res.groups.find((g) => g.moduleKey === group.moduleKey);
      if (updated) setDraft(initialDraft([updated]));
      setMessage({ tone: 'success', text: 'Settings saved.' });
      onSaved(res.groups);
    } catch (error) {
      setMessage({ tone: 'danger', text: errorMessage(error) });
    } finally {
      setSaving(false);
    }
  }

  const count = Object.keys(changes).length;

  return (
    <section
      aria-labelledby={`module-${group.moduleKey}`}
      className="rounded-[var(--radius-panel)] border border-line bg-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <h2 id={`module-${group.moduleKey}`} className="text-lg font-semibold">
          {group.moduleName}
        </h2>
        {editable ? (
          <Button size="sm" disabled={count === 0 || saving} onClick={() => void save()}>
            {count === 0 ? 'No changes' : `Save ${count} ${count === 1 ? 'change' : 'changes'}`}
          </Button>
        ) : null}
      </div>
      <div className="divide-y divide-line">
        {sections.map(([title, settings]) => (
          <div key={title} className="grid gap-5 px-5 py-5 md:grid-cols-[12rem_1fr]">
            <h3 className="font-medium text-muted">{title}</h3>
            <div className="max-w-xl space-y-5">
              {settings.map((setting) => (
                <SettingField
                  key={setting.key}
                  setting={setting}
                  value={draft[setting.key] as DraftValue}
                  disabled={!editable}
                  onChange={(value) =>
                    setDraft((current) => ({ ...current, [setting.key]: value }))
                  }
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      {message ? (
        <Alert tone={message.tone} className={cn('mx-5 mb-5')}>
          {message.text}
        </Alert>
      ) : null}
    </section>
  );
}

function SettingsAdmin() {
  const { can } = useAuth();
  const { data, error } = useApi(
    () => api.get<{ groups: AdminSettingsGroup[] }>('/v1/admin/settings'),
    [],
  );
  const [groups, setGroups] = useState<AdminSettingsGroup[] | null>(null);
  const current = groups ?? data?.groups ?? [];

  return (
    <>
      <PageHeader
        title="Settings"
        description="Every module adds its own settings here. Secret values are stored encrypted and never shown again."
      />
      {error ? <Alert tone="danger">{errorMessage(error)}</Alert> : null}
      <div className="space-y-6">
        {current.map((group) => (
          <ModuleSettings
            key={group.moduleKey}
            group={group}
            editable={can('settings.manage')}
            onSaved={setGroups}
          />
        ))}
      </div>
    </>
  );
}

export default function SettingsPage() {
  return (
    <RequirePermission permission="settings.read">
      <SettingsAdmin />
    </RequirePermission>
  );
}
