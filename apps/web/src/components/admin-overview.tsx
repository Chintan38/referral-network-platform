'use client';

import Link from 'next/link';
import { Panel } from './states';
import { useAuth } from '@/lib/auth';
import { iconFor } from '@/lib/icons';
import type { ExtensionSlot } from '@/lib/types';

/** Cards linking to every page of an admin section the viewer may open. */
export function SectionLinks({ slot, exclude }: { slot: ExtensionSlot; exclude: string }) {
  const { extensions } = useAuth();
  const items = (extensions?.slots[slot] ?? []).filter((item) => item.href !== exclude);
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => {
        const Icon = iconFor(item.icon);
        return (
          <li key={item.id}>
            <Link
              href={item.href ?? '#'}
              className="flex items-center gap-3 rounded-[var(--radius-panel)] border border-line bg-surface p-4 hover:bg-accent"
            >
              <Icon className="size-5 text-brand" aria-hidden="true" />
              <span className="font-medium">{item.label}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function StatTile({
  label,
  value,
  note,
  href,
  alert,
}: {
  label: string;
  value: string | number;
  note?: string;
  href?: string;
  alert?: boolean;
}) {
  const body = (
    <Panel className={alert ? 'border-warning' : undefined}>
      <p className="text-2xl font-semibold">{value}</p>
      <p className="text-sm text-muted">{label}</p>
      {note ? <p className="mt-0.5 text-xs text-muted">{note}</p> : null}
    </Panel>
  );
  return href ? (
    <Link href={href} className="block hover:opacity-90">
      {body}
    </Link>
  ) : (
    body
  );
}
