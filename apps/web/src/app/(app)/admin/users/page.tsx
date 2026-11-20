'use client';

import { useState, type FormEvent } from 'react';
import { PageHeader } from '@/components/page-header';
import { Pagination } from '@/components/pagination';
import { RequirePermission } from '@/components/require-permission';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableHead, TableRow, Td, Th } from '@/components/ui/table';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import type { AdminUser, Paginated, UserStatus } from '@/lib/types';
import { errorMessage, useApi } from '@/lib/use-api';
import { formatDateTime } from '@/lib/utils';

const STATUS_LABEL: Record<UserStatus, string> = {
  ACTIVE: 'Active',
  PENDING_APPROVAL: 'Waiting for approval',
  BLOCKED: 'Blocked',
};
const STATUS_TONE = { ACTIVE: 'success', PENDING_APPROVAL: 'warning', BLOCKED: 'danger' } as const;
const ASSIGNABLE_ROLES = ['ADMIN', 'SUPER_ADMIN'];

function CreateUserForm({ onCreated }: { onCreated: () => void }) {
  const { can } = useAuth();
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [roleKey, setRoleKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/v1/admin/users', {
        email,
        ...(fullName ? { fullName } : {}),
        ...(roleKey ? { roleKey } : {}),
      });
      setEmail('');
      setFullName('');
      setRoleKey('');
      onCreated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      className="mb-8 rounded-[var(--radius-panel)] border border-line bg-surface p-4"
    >
      <h2 className="mb-3 font-semibold">Create an account</h2>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_12rem_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="new-email">Email</Label>
          <Input
            id="new-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="new-name">Full name</Label>
          <Input id="new-name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="new-role">Extra role</Label>
          <Select
            id="new-role"
            value={roleKey}
            onChange={(e) => setRoleKey(e.target.value)}
            disabled={!can('role.assign')}
          >
            <option value="">None (member)</option>
            {ASSIGNABLE_ROLES.map((role) => (
              <option key={role} value={role}>
                {role}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" disabled={busy || !email}>
          Create account
        </Button>
      </div>
      {error ? (
        <Alert tone="danger" className="mt-3">
          {error}
        </Alert>
      ) : null}
    </form>
  );
}

function UsersAdmin() {
  const { can, me } = useAuth();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [actionError, setActionError] = useState<string | null>(null);
  const { data, error, reload } = useApi(
    () => api.get<Paginated<AdminUser>>('/v1/admin/users', { search, status, page, pageSize: 20 }),
    [search, status, page],
  );

  async function act(action: () => Promise<unknown>) {
    setActionError(null);
    try {
      await action();
      await reload();
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }

  const setUserStatus = (user: AdminUser, next: UserStatus) =>
    act(() => api.patch(`/v1/admin/users/${user.id}/status`, { status: next }));
  const grant = (user: AdminUser, roleKey: string) =>
    act(() => api.post(`/v1/admin/users/${user.id}/roles`, { roleKey }));
  const revoke = (user: AdminUser, roleKey: string) =>
    act(() => api.delete(`/v1/admin/users/${user.id}/roles/${roleKey}`));

  return (
    <>
      <PageHeader
        title="Users"
        description="Approve new members, verify them after checking their identity or GST, block accounts and manage administrator roles."
      />
      {can('user.create') ? <CreateUserForm onCreated={() => void reload()} /> : null}

      <div className="mb-4 flex flex-wrap gap-3">
        <Input
          type="search"
          placeholder="Search by email or name"
          aria-label="Search users"
          className="max-w-xs"
          value={search}
          onChange={(e) => {
            setPage(1);
            setSearch(e.target.value);
          }}
        />
        <Select
          aria-label="Filter by status"
          className="max-w-[14rem]"
          value={status}
          onChange={(e) => {
            setPage(1);
            setStatus(e.target.value);
          }}
        >
          <option value="">All statuses</option>
          <option value="PENDING_APPROVAL">Waiting for approval</option>
          <option value="ACTIVE">Active</option>
          <option value="BLOCKED">Blocked</option>
        </Select>
      </div>

      {error ? <Alert tone="danger">{errorMessage(error)}</Alert> : null}
      {actionError ? (
        <Alert tone="danger" className="mb-3">
          {actionError}
        </Alert>
      ) : null}

      <div className="rounded-[var(--radius-panel)] border border-line bg-surface">
        <Table>
          <TableHead>
            <TableRow>
              <Th>User</Th>
              <Th>Status</Th>
              <Th>Roles</Th>
              <Th>Last sign-in</Th>
              <Th className="text-right">Actions</Th>
            </TableRow>
          </TableHead>
          <TableBody>
            {data?.items.map((user) => {
              const roles = user.userRoles.map((r) => r.role.key);
              const self = user.id === me?.id;
              return (
                <TableRow key={user.id}>
                  <Td>
                    <p className="font-medium">{user.profile?.fullName ?? 'No name yet'}</p>
                    <p className="text-sm text-muted">{user.email}</p>
                  </Td>
                  <Td>
                    <Badge tone={STATUS_TONE[user.status]}>{STATUS_LABEL[user.status]}</Badge>
                    {user.profile?.verifiedAt ? (
                      <Badge tone="success" className="ml-1">
                        Verified
                      </Badge>
                    ) : null}
                  </Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      {roles.map((role) => (
                        <span key={role} className="inline-flex items-center gap-1">
                          <Badge tone={role === 'USER' ? 'neutral' : 'brand'}>{role}</Badge>
                          {role !== 'USER' && can('role.assign') ? (
                            <button
                              type="button"
                              className="text-xs text-muted underline"
                              onClick={() => void revoke(user, role)}
                              aria-label={`Remove ${role} from ${user.email}`}
                            >
                              remove
                            </button>
                          ) : null}
                        </span>
                      ))}
                    </div>
                  </Td>
                  <Td className="text-sm text-muted">{formatDateTime(user.lastLoginAt)}</Td>
                  <Td>
                    <div className="flex flex-wrap justify-end gap-2">
                      {can('user.manage') && !self ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            void act(() =>
                              api.patch(`/v1/admin/users/${user.id}/verification`, {
                                verified: !user.profile?.verifiedAt,
                              }),
                            )
                          }
                        >
                          {user.profile?.verifiedAt ? 'Remove verification' : 'Verify'}
                        </Button>
                      ) : null}
                      {can('user.manage') && !self && user.status === 'PENDING_APPROVAL' ? (
                        <Button size="sm" onClick={() => void setUserStatus(user, 'ACTIVE')}>
                          Approve
                        </Button>
                      ) : null}
                      {can('user.manage') && !self && user.status !== 'BLOCKED' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void setUserStatus(user, 'BLOCKED')}
                        >
                          Block
                        </Button>
                      ) : null}
                      {can('user.manage') && !self && user.status === 'BLOCKED' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void setUserStatus(user, 'ACTIVE')}
                        >
                          Unblock
                        </Button>
                      ) : null}
                      {can('role.assign')
                        ? ASSIGNABLE_ROLES.filter((r) => !roles.includes(r)).map((role) => (
                            <Button
                              key={role}
                              size="sm"
                              variant="ghost"
                              onClick={() => void grant(user, role)}
                            >
                              Make {role === 'ADMIN' ? 'Admin' : 'Super Admin'}
                            </Button>
                          ))
                        : null}
                    </div>
                  </Td>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        {data && data.items.length === 0 ? (
          <p className="px-4 py-6 text-muted">No users match these filters.</p>
        ) : null}
      </div>
      {data ? (
        <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
      ) : null}
    </>
  );
}

export default function UsersPage() {
  return (
    <RequirePermission permission="user.read">
      <UsersAdmin />
    </RequirePermission>
  );
}
