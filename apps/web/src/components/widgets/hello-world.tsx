'use client';

import Link from 'next/link';
import { usePublicSettings } from '@/lib/public-settings';

/** Dashboard widget of the example Hello World plugin (component key "hello-world.widget"). */
export function HelloWorldWidget() {
  const greeting = usePublicSettings()['hello-world.greeting'] ?? 'Hello';
  return (
    <div className="space-y-3 text-[15px]">
      <p className="text-2xl font-semibold">{greeting} 👋</p>
      <p className="text-muted">
        This card comes from the Hello World plugin. A Super Admin can turn it off in Modules or
        change the greeting in Settings.
      </p>
      <Link className="text-brand underline underline-offset-4" href="/hello">
        Open the plugin page
      </Link>
    </div>
  );
}
