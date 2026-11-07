'use client';

import type { BusinessGroupView, MyMembership } from '@rnp/shared';
import { BadgeCheck } from 'lucide-react';
import Link from 'next/link';
import { PageHeader } from '@/components/page-header';
import { Logo } from '@/components/people-bits';
import { ErrorState, LoadingList } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';
import { useApi } from '@/lib/use-api';

/** Business groups: the member's own first, then every other group. */
export default function GroupsPage() {
  const groups = useApi(
    () => api.get<{ items: BusinessGroupView[] }>('/v1/master/groups', undefined, { auth: false }),
    [],
  );
  const mine = useApi(() => api.get<{ items: MyMembership[] }>('/v1/me/memberships'), []);

  if (groups.error) return <ErrorState error={groups.error} onRetry={() => void groups.reload()} />;
  if (!groups.data || !mine.data) return <LoadingList rows={3} />;

  const status = new Map(mine.data.items.map((m) => [m.groupId, m.status]));
  const sorted = [...groups.data.items].sort(
    (a, b) => Number(status.has(b.id)) - Number(status.has(a.id)) || a.name.localeCompare(b.name),
  );

  return (
    <>
      <PageHeader
        title="Business groups"
        description="Each group has a space with its member directory, announcements, asks and leaderboard. Announcements are for verified members."
        actions={
          <Button asChild variant="outline">
            <Link href="/settings/profile">Join a group</Link>
          </Button>
        }
      />
      <ul className="grid gap-3 sm:grid-cols-2">
        {sorted.map((group) => {
          const membership = status.get(group.id);
          const chapters = group.cities.reduce((n, c) => n + c.chapters.length, 0);
          return (
            <li key={group.id}>
              <Link
                href={`/groups/${group.id}`}
                className="flex items-center gap-3 rounded-[var(--radius-panel)] border border-line bg-surface p-4 hover:bg-accent"
              >
                <Logo name={group.name} url={group.logoUrl} className="size-12" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{group.name}</p>
                  <p className="text-sm text-muted">
                    {group.cities.length} {group.cities.length === 1 ? 'city' : 'cities'} ·{' '}
                    {chapters} {chapters === 1 ? 'chapter' : 'chapters'}
                  </p>
                </div>
                {membership === 'VERIFIED' ? (
                  <Badge tone="success">
                    <BadgeCheck className="mr-1 size-3" aria-hidden="true" /> Member
                  </Badge>
                ) : membership === 'PENDING' ? (
                  <Badge tone="warning">Waiting for verification</Badge>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
