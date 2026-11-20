'use client';

import { useState, type FormEvent } from 'react';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { ErrorState, LoadingList, Panel } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { api, ApiRequestError } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import type { AdminUser, Paginated } from '@/lib/types';
import { errorMessage, useApi } from '@/lib/use-api';
import { formatDateTime } from '@/lib/utils';

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'] as const;
type AdminRole = (typeof ADMIN_ROLES)[number];

function AddAdminForm({ onAdded }: { onAdded: () => void }) {
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<AdminRole>('ADMIN');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    const address = email.trim().toLowerCase();
    try {
      // An existing member is promoted; a new address gets an account with the role.
      const existing = await api.get<Paginated<AdminUser>>('/v1/admin/users', {
        search: address,
        pageSize: 5,
      });
      const user = existing.items.find((u) => u.email === address);
      if (user) {
        await api.post(`/v1/admin/users/${user.id}/roles`, { roleKey: role });
      } else {
        await api.post('/v1/admin/users', {
          email: address,
          fullName: fullName.trim() || undefined,
          roleKey: role,
        });
      }
      setMessage({
        tone: 'success',
        text: `${address} is now ${role === 'ADMIN' ? 'an Admin' : 'a Super Admin'}. They sign in with an email code.`,
      });
      setEmail('');
      setFullName('');
      onAdded();
    } catch (err) {
      setMessage({
        tone: 'danger',
        text: err instanceof ApiRequestError ? err.message : errorMessage(err),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <h2 className="mb-3 font-semibold">Add an admin</h2>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[1fr_1fr_10rem_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="admin-email">Email</Label>
          <Input
            id="admin-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="admin-name">Name (for new accounts)</Label>
          <Input id="admin-name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="admin-role">Role</Label>
          <Select
            id="admin-role"
            value={role}
            onChange={(e) => setRole(e.target.value as AdminRole)}
          >
            <option value="ADMIN">Admin</option>
            <option value="SUPER_ADMIN">Super Admin</option>
          </Select>
        </div>
        <Button type="submit" disabled={busy || !email.includes('@')}>
          Add
        </Button>
      </form>
      <p className="mt-3 text-sm text-muted">
        What each role may do is set under Roles and permissions.
      </p>
      {message ? (
        <Alert tone={message.tone} className="mt-3">
          {message.text}
        </Alert>
      ) : null}
    </Panel>
  );
}

function RoleList({ role, onChanged }: { role: AdminRole; onChanged: number }) {
  const { me } = useAuth();
  const { data, error, reload } = useApi(
    () => api.get<Paginated<AdminUser>>('/v1/admin/users', { role, pageSize: 100 }),
    [role, onChanged],
  );
  const [actionError, setActionError] = useState<string | null>(null);

  async function revoke(user: AdminUser) {
    if (!window.confirm(`Remove the ${role} role from ${user.email}?`)) return;
    setActionError(null);
    try {
      await api.delete(`/v1/admin/users/${user.id}/roles/${role}`);
      await reload();
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }

  return (
    <section aria-labelledby={`role-${role}`}>
      <h2 id={`role-${role}`} className="mb-3 font-semibold">
        {role === 'ADMIN' ? 'Admins' : 'Super Admins'}
      </h2>
      {actionError ? (
        <Alert tone="danger" className="mb-3">
          {actionError}
        </Alert>
      ) : null}
      {error ? (
        <ErrorState error={error} onRetry={() => void reload()} />
      ) : !data ? (
        <LoadingList rows={2} />
      ) : data.items.length === 0 ? (
        <p className="text-[15px] text-muted">Nobody yet.</p>
      ) : (
        <ul className="divide-y divide-line rounded-[var(--radius-panel)] border border-line bg-surface">
          {data.items.map((user) => (
            <li
              key={user.id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            >
              <div className="min-w-0">
                <p className="font-medium">
                  {user.profile?.fullName ?? 'No name yet'}
                  {user.id === me?.id ? <Badge className="ml-2">You</Badge> : null}
                </p>
                <p className="text-sm text-muted">
                  {user.email} · last sign-in {formatDateTime(user.lastLoginAt)}
                </p>
              </div>
              {user.id !== me?.id ? (
                <Button variant="ghost" size="sm" onClick={() => void revoke(user)}>
                  Remove role
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AdminsPage() {
  const [version, setVersion] = useState(0);
  return (
    <>
      <PageHeader
        title="Admins"
        description="People who run the platform. Admins handle members, moderation, support and master data; Super Admins also manage admins, permissions, modules and settings."
      />
      <div className="space-y-8">
        <AddAdminForm onAdded={() => setVersion((v) => v + 1)} />
        {ADMIN_ROLES.map((role) => (
          <RoleList key={role} role={role} onChanged={version} />
        ))}
      </div>
    </>
  );
}

export default function SuperAdminAdminsPage() {
  return (
    <RequirePermission permission="role.assign">
      <AdminsPage />
    </RequirePermission>
  );
}
