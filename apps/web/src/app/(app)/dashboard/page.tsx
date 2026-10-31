'use client';

import { PageHeader } from '@/components/page-header';
import { WIDGETS } from '@/components/widgets/registry';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';

const SIZE: Record<string, string> = {
  sm: 'lg:col-span-1',
  md: 'lg:col-span-1',
  lg: 'lg:col-span-2',
  full: 'lg:col-span-2',
};

export default function DashboardPage() {
  const { me, extensions } = useAuth();
  const name = me?.profile?.fullName?.split(' ')[0];
  const widgets = (extensions?.slots.dashboardWidget ?? []).filter(
    (w) => w.component && WIDGETS[w.component],
  );

  return (
    <>
      <PageHeader
        title={name ? `Hello, ${name}` : 'Hello'}
        description="Your account at a glance."
      />
      <div className="grid gap-4 lg:grid-cols-2">
        {widgets.map((widget) => {
          const Widget = WIDGETS[widget.component!]!;
          return (
            <section
              key={widget.id}
              aria-labelledby={`${widget.id}-title`}
              className={cn(
                'rounded-[var(--radius-panel)] border border-line bg-surface p-5',
                SIZE[widget.size ?? 'md'],
              )}
            >
              <h2 id={`${widget.id}-title`} className="mb-4 font-semibold">
                {widget.label}
              </h2>
              <Widget extension={widget} />
            </section>
          );
        })}
      </div>
    </>
  );
}
