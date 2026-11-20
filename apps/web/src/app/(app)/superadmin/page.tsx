'use client';

import Link from 'next/link';
import { SectionLinks } from '@/components/admin-overview';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { Panel } from '@/components/states';

/** The Super Admin area: admins, permissions, modules, settings and platform logs. */
export default function SuperAdminHomePage() {
  return (
    <RequirePermission permission="role.assign">
      <PageHeader
        title="Super Admin"
        description="Everything an admin can do, plus admins and permissions, modules and plugins, platform settings and logs."
      />
      <div className="space-y-8">
        <SectionLinks slot="superAdminPage" exclude="/superadmin" />
        <Panel>
          <h2 className="mb-2 font-semibold">Where to find</h2>
          <ul className="list-disc space-y-1 pl-5 text-[15px]">
            <li>
              Matching rules (members asked per ask, response days, give-to-get) and point values,
              levels and the monthly cap:{' '}
              <Link className="text-brand underline underline-offset-4" href="/superadmin/settings">
                Settings
              </Link>
              .
            </li>
            <li>
              Points adjustments and reversals:{' '}
              <Link className="text-brand underline underline-offset-4" href="/admin/points">
                Points
              </Link>
              .
            </li>
            <li>
              Plans, prices, coupons, payment methods and the manual payment queue arrive with
              payments (Phase 8).
            </li>
          </ul>
        </Panel>
      </div>
    </RequirePermission>
  );
}
