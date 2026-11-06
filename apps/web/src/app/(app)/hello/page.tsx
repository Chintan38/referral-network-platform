'use client';

import Link from 'next/link';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { useAuth } from '@/lib/auth';
import { usePublicSettings } from '@/lib/public-settings';

/** Page of the example Hello World plugin. Reached from its menu item. */
export default function HelloPage() {
  const { extensions } = useAuth();
  const greeting = usePublicSettings()['hello-world.greeting'] ?? 'Hello';
  const enabled = extensions?.slots.menu.some((item) => item.moduleKey === 'hello-world');

  if (extensions && !enabled) {
    return (
      <>
        <PageHeader title="Hello World" />
        <Alert tone="warning">
          The Hello World plugin is turned off.{' '}
          <Link className="underline underline-offset-4" href="/dashboard">
            Back to the dashboard
          </Link>
        </Alert>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Hello World" description="An example page added by a plugin." />
      <div className="max-w-2xl space-y-4 rounded-[var(--radius-panel)] border border-line bg-surface p-5 text-[15px]">
        <p className="text-2xl font-semibold">{greeting}, world!</p>
        <p>
          The plugin declares this page&apos;s menu item and a dashboard widget in its manifest. The
          API registers the plugin like a built-in module, so disabling it in Admin &gt; Modules
          hides both for every user without a code change.
        </p>
        <p className="text-muted">
          Source: <code>plugins/hello-world</code>
        </p>
      </div>
    </>
  );
}
