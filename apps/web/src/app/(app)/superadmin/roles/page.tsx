'use client';

import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import type { PermissionItem, RoleItem } from '@/lib/types';
import { errorMessage, useApi } from '@/lib/use-api';

function RoleEditor({
  role,
  permissions,
  editable,
  onSaved,
}: {
  role: RoleItem;
  permissions: PermissionItem[];
  editable: boolean;
  onSaved: () => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set(role.permissions));
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const changed =
    selected.size !== role.permissions.length || role.permissions.some((key) => !selected.has(key));
  const byModule = permissions.reduce<Record<string, PermissionItem[]>>((acc, p) => {
    (acc[p.moduleKey] ??= []).push(p);
    return acc;
  }, {});

  function toggle(key: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function save() {
    setMessage(null);
    try {
      await api.put(`/v1/admin/roles/${role.key}/permissions`, { permissionKeys: [...selected] });
      setMessage({ tone: 'success', text: 'Permissions saved. They apply immediately.' });
      onSaved();
    } catch (error) {
      setMessage({ tone: 'danger', text: errorMessage(error) });
    }
  }

  const readOnly = !editable || role.locked;

  return (
    <section
      className="rounded-[var(--radius-panel)] border border-line bg-surface p-5"
      aria-labelledby={`role-${role.key}`}
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={`role-${role.key}`} className="text-lg font-semibold">
            {role.name}
          </h2>
          <p className="text-muted">{role.description}</p>
          <p className="text-sm text-muted">
            {role.memberCount} {role.memberCount === 1 ? 'member' : 'members'}
            {role.locked ? '. Always holds every permission.' : ''}
          </p>
        </div>
        {!readOnly ? (
          <Button size="sm" disabled={!changed} onClick={() => void save()}>
            Save permissions
          </Button>
        ) : null}
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        {Object.entries(byModule).map(([moduleKey, items]) => (
          <fieldset key={moduleKey}>
            <legend className="mb-2 text-sm font-medium text-muted">Module: {moduleKey}</legend>
            <ul className="space-y-1.5">
              {items.map((p) => (
                <li key={p.key}>
                  <label className="flex items-start gap-2 text-[15px]">
                    <input
                      type="checkbox"
                      className="mt-1 size-4 accent-[var(--brand)]"
                      checked={role.locked || selected.has(p.key)}
                      disabled={readOnly}
                      onChange={() => toggle(p.key)}
                    />
                    <span>
                      {p.description} <code className="text-xs text-muted">{p.key}</code>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        ))}
      </div>
      {message ? (
        <Alert tone={message.tone} className="mt-4">
          {message.text}
        </Alert>
      ) : null}
    </section>
  );
}

function RolesAdmin() {
  const { can } = useAuth();
  const roles = useApi(() => api.get<{ items: RoleItem[] }>('/v1/admin/roles'), []);
  const permissions = useApi(
    () => api.get<{ items: PermissionItem[] }>('/v1/admin/permissions'),
    [],
  );

  return (
    <>
      <PageHeader
        title="Roles"
        description="Access is checked by permission. Change what each role may do; members get the change at once."
      />
      {roles.error ? <Alert tone="danger">{errorMessage(roles.error)}</Alert> : null}
      <div className="space-y-5">
        {roles.data && permissions.data
          ? roles.data.items.map((role) => (
              <RoleEditor
                key={`${role.key}-${role.permissions.join(',')}`}
                role={role}
                permissions={permissions.data!.items}
                editable={can('permission.manage')}
                onSaved={() => void roles.reload()}
              />
            ))
          : null}
      </div>
    </>
  );
}

export default function RolesPage() {
  return (
    <RequirePermission permission="role.read">
      <RolesAdmin />
    </RequirePermission>
  );
}
