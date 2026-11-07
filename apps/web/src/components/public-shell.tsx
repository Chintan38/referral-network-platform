'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Button } from './ui/button';
import { useAuth } from '@/lib/auth';
import { usePublicSettings } from '@/lib/public-settings';

/** Header and footer of pages that guests can open (home, browse, ask search). */
export function PublicShell({ children }: { children: ReactNode }) {
  const settings = usePublicSettings();
  const { status } = useAuth();
  const signedIn = status === 'authenticated';
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-4 sm:px-5">
          <Link href="/" className="text-lg font-semibold leading-tight">
            {settings['platform.name']}
          </Link>
          <nav aria-label="Site" className="flex items-center gap-1 sm:gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link href="/browse">Browse people</Link>
            </Button>
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link href="/asks">Browse asks</Link>
            </Button>
            <Button asChild variant={signedIn ? 'default' : 'outline'} size="sm">
              <Link href={signedIn ? '/dashboard' : '/login'}>
                {signedIn ? 'Dashboard' : 'Sign in'}
              </Link>
            </Button>
          </nav>
        </div>
      </header>
      <div className="flex-1">{children}</div>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-5xl flex-wrap justify-between gap-2 px-4 py-6 text-sm text-muted sm:px-5">
          <span>
            Members&apos; contacts stay private unless a member lists them, with the person&apos;s
            consent.
          </span>
          <a className="underline" href={`mailto:${settings['platform.support_email']}`}>
            {settings['platform.support_email']}
          </a>
        </div>
      </footer>
    </div>
  );
}
