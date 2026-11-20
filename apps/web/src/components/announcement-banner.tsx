'use client';

import type { PlatformAnnouncementView } from '@rnp/shared';
import { Megaphone, X } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api-client';
import { useApi } from '@/lib/use-api';
import { cn } from '@/lib/utils';

const DISMISSED_KEY = 'rnp.dismissedAnnouncements';

function readDismissed(): string[] {
  try {
    return JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
}

/** Current platform announcements at the top of every app page; members can dismiss them. */
export function AnnouncementBanner() {
  const { data } = useApi(
    () => api.get<{ items: PlatformAnnouncementView[] }>('/v1/announcements/current'),
    [],
  );
  const [dismissed, setDismissed] = useState<string[]>(() =>
    typeof window === 'undefined' ? [] : readDismissed(),
  );
  const items = (data?.items ?? []).filter((a) => !dismissed.includes(a.id));
  if (items.length === 0) return null;

  function dismiss(id: string) {
    const next = [...dismissed, id];
    setDismissed(next);
    try {
      localStorage.setItem(DISMISSED_KEY, JSON.stringify(next.slice(-50)));
    } catch {
      // Private mode: the banner simply comes back next time.
    }
  }

  return (
    <div className="mb-6 space-y-2">
      {items.map((a) => (
        <div
          key={a.id}
          role="status"
          className={cn(
            'flex items-start gap-3 rounded-[var(--radius-panel)] border px-4 py-3',
            a.important ? 'border-warning bg-warning/10' : 'border-brand/30 bg-brand/5',
          )}
        >
          <Megaphone className="mt-0.5 size-5 shrink-0 text-brand" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{a.title}</p>
            <p className="whitespace-pre-line text-[15px]">{a.body}</p>
          </div>
          <button
            type="button"
            onClick={() => dismiss(a.id)}
            className="rounded p-1 text-muted hover:bg-accent"
            aria-label={`Dismiss ${a.title}`}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
