'use client';

import type { AdminStats } from '@rnp/shared';
import { SectionLinks, StatTile } from '@/components/admin-overview';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { ErrorState, LoadingList } from '@/components/states';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/use-api';

function percent(value: number | null): string {
  return value === null ? '–' : `${Math.round(value * 100)}%`;
}

function Stats() {
  const { data, error, reload } = useApi(() => api.get<AdminStats>('/v1/admin/stats'), []);
  if (error) return <ErrorState error={error} onRetry={() => void reload()} />;
  if (!data) return <LoadingList rows={2} />;
  return (
    <div className="space-y-6">
      <section aria-labelledby="queues">
        <h2 id="queues" className="mb-3 font-semibold">
          Waiting for you
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <StatTile
            label="Members waiting for approval"
            value={data.users.pendingApproval}
            href="/admin/users"
            alert={data.users.pendingApproval > 0}
          />
          <StatTile
            label="Open reports"
            value={data.moderation.openReports}
            href="/admin/moderation"
            alert={data.moderation.openReports > 0}
          />
          <StatTile
            label="Open support tickets"
            value={data.support.openTickets}
            href="/admin/support"
            alert={data.support.openTickets > 0}
          />
        </div>
      </section>
      <section aria-labelledby="members">
        <h2 id="members" className="mb-3 font-semibold">
          Members
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile label="Members" value={data.users.total} note={`${data.users.active} active`} />
          <StatTile label="New in 30 days" value={data.users.newLast30Days} />
          <StatTile label="Signed in within 30 days" value={data.users.activeLast30Days} />
          <StatTile
            label="Verified"
            value={data.users.verified}
            note={`${data.users.blocked} blocked`}
          />
        </div>
      </section>
      {data.network ? (
        <section aria-labelledby="network">
          <h2 id="network" className="mb-3 font-semibold">
            Asks and introductions
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatTile
              label="Asks"
              value={data.network.asks}
              note={`${data.network.openAsks} open · ${data.network.asksLast30Days} in 30 days`}
            />
            <StatTile label="Match rate" value={percent(data.network.matchRate)} />
            <StatTile label="Introductions" value={data.network.introductions} />
            <StatTile label="Introduction success rate" value={percent(data.network.successRate)} />
          </div>
        </section>
      ) : null}
      <p className="text-sm text-muted">Graphs and trends come with the analytics dashboards.</p>
    </div>
  );
}

/** The admin area: what needs attention, key numbers and every admin tool. */
export default function AdminHomePage() {
  const { can } = useAuth();
  return (
    <RequirePermission permission="user.read">
      <PageHeader
        title="Admin"
        description="Members, moderation, support and master data. Admins never see the contact details of a member's connections."
      />
      <div className="space-y-8">
        {can('admin.stats') ? <Stats /> : null}
        <section aria-labelledby="tools">
          <h2 id="tools" className="mb-3 font-semibold">
            Tools
          </h2>
          <SectionLinks slot="adminPage" exclude="/admin" />
        </section>
      </div>
    </RequirePermission>
  );
}
