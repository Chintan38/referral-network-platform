'use client';

import Link from 'next/link';
import type { ComponentType } from 'react';
import { Badge } from '../ui/badge';
import { HelloWorldWidget } from './hello-world';
import { NetworkSummaryWidget } from './network-summary';
import { useAuth } from '@/lib/auth';
import type { UiExtension } from '@/lib/types';
import { formatDateTime } from '@/lib/utils';

function AccountSummary() {
  const { me } = useAuth();
  if (!me) return null;
  const roles = me.roles.map((r) => r.key);
  return (
    <div>
      <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-[15px]">
        <dt className="text-muted">Status</dt>
        <dd>
          <Badge
            tone={
              me.status === 'ACTIVE' ? 'success' : me.status === 'BLOCKED' ? 'danger' : 'warning'
            }
          >
            {me.status === 'PENDING_APPROVAL'
              ? 'Waiting for approval'
              : me.status === 'ACTIVE'
                ? 'Active'
                : 'Blocked'}
          </Badge>
        </dd>
        <dt className="text-muted">Roles</dt>
        <dd>{roles.join(', ')}</dd>
        <dt className="text-muted">Member since</dt>
        <dd>{formatDateTime(me.createdAt)}</dd>
      </dl>
      {!me.profile?.fullName ? (
        <p className="mt-4 text-[15px]">
          Add your name so members know who is asking.{' '}
          <Link className="text-brand underline underline-offset-4" href="/settings/profile">
            Complete your profile
          </Link>
        </p>
      ) : null}
    </div>
  );
}

/**
 * Dashboard widgets by component key. Modules contribute widgets through their manifest
 * (slot "dashboardWidget"); keys without a component here are skipped.
 */
export const WIDGETS: Record<string, ComponentType<{ extension: UiExtension }>> = {
  'core.account-summary': AccountSummary,
  'hello-world.widget': HelloWorldWidget,
  'network.summary': NetworkSummaryWidget,
};
