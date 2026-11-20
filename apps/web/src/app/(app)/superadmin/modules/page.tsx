'use client';

import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import type { ModuleItem } from '@/lib/types';
import { errorMessage, useApi } from '@/lib/use-api';

function ModulesAdmin() {
  const { can, reload: reloadAuth } = useAuth();
  const { data, error, reload } = useApi(
    () => api.get<{ items: ModuleItem[] }>('/v1/admin/modules'),
    [],
  );
  const [actionError, setActionError] = useState<string | null>(null);

  async function toggle(module: ModuleItem, enabled: boolean) {
    setActionError(null);
    try {
      await api.patch(`/v1/admin/modules/${module.key}`, { enabled });
      await Promise.all([reload(), reloadAuth()]);
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }

  return (
    <>
      <PageHeader
        title="Modules"
        description="Switching a module off hides its pages, menu items and API routes. Its data is kept."
      />
      {error ? <Alert tone="danger">{errorMessage(error)}</Alert> : null}
      {actionError ? (
        <Alert tone="danger" className="mb-3">
          {actionError}
        </Alert>
      ) : null}
      <ul className="divide-y divide-line rounded-[var(--radius-panel)] border border-line bg-surface">
        {data?.items.map((module) => (
          <li
            key={module.key}
            className="flex flex-wrap items-start justify-between gap-4 px-4 py-4"
          >
            <div className="max-w-2xl">
              <p className="font-semibold">
                {module.name} <span className="font-normal text-muted">v{module.version}</span>{' '}
                {module.kind !== 'module' ? <Badge>{module.kind}</Badge> : null}{' '}
                {module.required ? <Badge tone="brand">Required</Badge> : null}{' '}
                {module.enabled && !module.active ? <Badge tone="warning">Inactive</Badge> : null}
              </p>
              <p className="mt-0.5 text-muted">{module.description}</p>
              <p className="mt-1 text-sm text-muted">
                {module.dependencies.length > 0
                  ? `Needs ${module.dependencies.map((d) => d.key).join(', ')}. `
                  : ''}
                {module.dependents.length > 0 ? `Used by ${module.dependents.join(', ')}. ` : ''}
                {module.routes} API routes, {module.settings} settings, {module.permissions.length}{' '}
                permissions.
              </p>
              {module.inactiveReason ? (
                <p className="mt-1 text-sm text-warning">{module.inactiveReason}</p>
              ) : null}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <span className="sr-only">
                {module.enabled ? `Disable ${module.name}` : `Enable ${module.name}`}
              </span>
              <Switch
                checked={module.enabled}
                disabled={module.required || !can('module.manage')}
                onCheckedChange={(checked) => void toggle(module, checked)}
              />
              <span aria-hidden="true">{module.enabled ? 'On' : 'Off'}</span>
            </label>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function ModulesPage() {
  return (
    <RequirePermission permission="module.read">
      <ModulesAdmin />
    </RequirePermission>
  );
}
