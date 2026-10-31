'use client';

import type { ReactNode } from 'react';
import { useAuth } from '@/lib/auth';

/** Renders children only for users holding the permission. The API enforces the same rule. */
export function RequirePermission({
  permission,
  children,
}: {
  permission: string;
  children: ReactNode;
}) {
  const { can } = useAuth();
  if (!can(permission)) {
    return (
      <div className="max-w-lg">
        <h1 className="text-2xl font-semibold">No access</h1>
        <p className="mt-2 text-muted">
          Your account does not have the{' '}
          <code className="rounded bg-line/60 px-1">{permission}</code> permission. Ask a Super
          Admin if you need it.
        </p>
      </div>
    );
  }
  return <>{children}</>;
}
