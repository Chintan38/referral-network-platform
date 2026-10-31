'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { usePublicSettings } from '@/lib/public-settings';

const STEPS = [
  {
    title: 'Post an ask',
    body: 'Say who you need to reach: the company, the department and the level. For example, Purchase, Manager or above, at L&T.',
  },
  {
    title: 'A member who knows someone there accepts',
    body: 'Members whose private contacts match are told about your ask. Each one decides whether to help. Their contacts are never shown to you or to anyone else.',
  },
  {
    title: 'You are introduced',
    body: 'A chat opens between you and the member, and the member makes the introduction.',
  },
];

export default function HomePage() {
  const settings = usePublicSettings();
  const { status } = useAuth();
  const signedIn = status === 'authenticated';

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-5 py-5">
        <span className="text-lg font-semibold">{settings['platform.name']}</span>
        <Button asChild variant="outline" size="sm">
          <Link href={signedIn ? '/dashboard' : '/login'}>
            {signedIn ? 'Open dashboard' : 'Sign in'}
          </Link>
        </Button>
      </header>

      <main className="mx-auto max-w-5xl px-5 pb-20 pt-10 sm:pt-20">
        <h1 className="max-w-3xl text-[40px] font-bold leading-[1.08] tracking-tight sm:text-[64px]">
          Get introduced through people who already know them.
        </h1>
        <p className="mt-6 max-w-xl text-lg text-muted">
          A private referral network for business owners and professionals, whether you belong to
          BNI, Rotary, Lions, a trade association or no group at all.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild size="lg">
            <Link href={signedIn ? '/dashboard' : '/login'}>
              {signedIn ? 'Open dashboard' : 'Sign in with email'}
            </Link>
          </Button>
        </div>

        <section aria-labelledby="how" className="mt-20 max-w-2xl">
          <h2 id="how" className="text-xl font-semibold">
            How an introduction happens
          </h2>
          <ol className="mt-6">
            {STEPS.map((step, index) => (
              <li
                key={step.title}
                className="relative grid grid-cols-[2.5rem_1fr] gap-4 pb-8 last:pb-0"
              >
                {index < STEPS.length - 1 ? (
                  <span
                    aria-hidden="true"
                    className="absolute left-[1.2rem] top-10 bottom-0 w-px bg-brand/40"
                  />
                ) : null}
                <span className="flex size-10 items-center justify-center rounded-full border-2 border-brand bg-surface font-semibold text-brand">
                  {index + 1}
                </span>
                <div className="pt-1.5">
                  <h3 className="font-semibold">{step.title}</h3>
                  <p className="mt-1 text-muted">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto max-w-5xl px-5 py-6 text-sm text-muted">
          Questions:{' '}
          <a className="underline" href={`mailto:${settings['platform.support_email']}`}>
            {settings['platform.support_email']}
          </a>
        </div>
      </footer>
    </div>
  );
}
