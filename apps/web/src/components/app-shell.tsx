'use client';

import { Bell, LogOut, Menu, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Dialog } from 'radix-ui';
import { useEffect, useState, type ReactNode } from 'react';
import { AnnouncementBanner } from './announcement-banner';
import { Alert } from './ui/alert';
import { Button } from './ui/button';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth';
import { iconFor } from '@/lib/icons';
import { usePublicSettings } from '@/lib/public-settings';
import type { UiExtension } from '@/lib/types';
import { cn } from '@/lib/utils';

function NavSection({
  title,
  items,
  pathname,
  onNavigate,
}: {
  title?: string;
  items: UiExtension[];
  pathname: string;
  onNavigate?: () => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="mb-6">
      {title ? <h2 className="mb-1.5 px-3 text-sm text-muted">{title}</h2> : null}
      <ul className="space-y-0.5">
        {items.map((item) => {
          const Icon = iconFor(item.icon);
          const active = item.href
            ? pathname === item.href || pathname.startsWith(`${item.href}/`)
            : false;
          return (
            <li key={item.id}>
              <Link
                href={item.href ?? '#'}
                onClick={onNavigate}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2 text-[15px]',
                  active ? 'bg-brand/10 font-medium text-brand' : 'hover:bg-accent',
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { status, me, extensions, signOut } = useAuth();
  const settings = usePublicSettings();
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (status === 'anonymous') router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [status, pathname, router]);

  useEffect(() => {
    if (status !== 'authenticated') return;
    let cancelled = false;
    const load = () =>
      api
        .get<{ count: number }>('/v1/notifications/unread-count')
        .then((res) => {
          if (!cancelled) setUnread(res.count);
        })
        .catch(() => undefined);
    void load();
    const timer = setInterval(load, 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [status, pathname]);

  if (status !== 'authenticated' || !me || !extensions) {
    return (
      <div className="flex min-h-dvh items-center justify-center text-muted" aria-busy="true">
        Loading…
      </div>
    );
  }

  const nav = (onNavigate?: () => void) => (
    <nav aria-label="Main">
      <NavSection items={extensions.slots.menu} pathname={pathname} onNavigate={onNavigate} />
      <NavSection
        title="Your account"
        items={extensions.slots.settingsPage}
        pathname={pathname}
        onNavigate={onNavigate}
      />
      <NavSection
        title="Administration"
        items={extensions.slots.adminPage}
        pathname={pathname}
        onNavigate={onNavigate}
      />
      <NavSection
        title="Super Admin"
        items={extensions.slots.superAdminPage ?? []}
        pathname={pathname}
        onNavigate={onNavigate}
      />
    </nav>
  );

  async function handleSignOut() {
    await signOut();
    router.replace('/login');
  }

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="hidden border-r border-line bg-surface lg:block">
        <div className="sticky top-0 flex h-dvh flex-col px-3 py-5">
          <Link href="/dashboard" className="mb-6 px-3 text-lg font-semibold leading-tight">
            {settings['platform.name']}
          </Link>
          <div className="flex-1 overflow-y-auto">{nav()}</div>
          <div className="border-t border-line px-3 pt-3 text-sm">
            <p className="truncate font-medium">{me.profile?.fullName ?? me.email}</p>
            <p className="truncate text-muted">{me.email}</p>
            <Button
              variant="ghost"
              size="sm"
              className="mt-2 -ml-3"
              onClick={() => void handleSignOut()}
            >
              <LogOut aria-hidden="true" /> Sign out
            </Button>
          </div>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-line bg-surface/95 px-4 backdrop-blur lg:justify-end lg:px-8">
          <Dialog.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
            <Dialog.Trigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu">
                <Menu aria-hidden="true" />
              </Button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/30" />
              <Dialog.Content className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col bg-surface px-3 py-4 shadow-xl">
                <div className="mb-4 flex items-center justify-between px-3">
                  <Dialog.Title className="text-lg font-semibold">
                    {settings['platform.name']}
                  </Dialog.Title>
                  <Dialog.Close asChild>
                    <Button variant="ghost" size="icon" aria-label="Close menu">
                      <X aria-hidden="true" />
                    </Button>
                  </Dialog.Close>
                </div>
                <Dialog.Description className="sr-only">Navigation</Dialog.Description>
                <div className="flex-1 overflow-y-auto">{nav(() => setDrawerOpen(false))}</div>
                <Button
                  variant="ghost"
                  className="justify-start"
                  onClick={() => void handleSignOut()}
                >
                  <LogOut aria-hidden="true" /> Sign out
                </Button>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
          <span className="font-semibold lg:hidden">{settings['platform.name']}</span>
          <Link
            href="/notifications"
            className="relative inline-flex size-10 items-center justify-center rounded-[var(--radius-control)] hover:bg-accent"
            aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
          >
            <Bell className="size-5" aria-hidden="true" />
            {unread > 0 ? (
              <span className="absolute right-1.5 top-1.5 min-w-4 rounded-full bg-marigold px-1 text-center text-[11px] font-semibold leading-4 text-ink">
                {unread > 99 ? '99+' : unread}
              </span>
            ) : null}
          </Link>
        </header>

        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-10">
          {me.status === 'PENDING_APPROVAL' ? (
            <Alert tone="warning" className="mb-6">
              Your account is waiting for approval by an administrator. You can complete your
              profile in the meantime.
            </Alert>
          ) : null}
          <AnnouncementBanner />
          {children}
        </main>
      </div>
    </div>
  );
}
