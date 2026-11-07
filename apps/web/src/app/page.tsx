'use client';

import type { PublicAskView, TestimonialView } from '@rnp/shared';
import Link from 'next/link';
import { Leaderboard } from '@/components/leaderboard';
import { MagicAskBox } from '@/components/magic-ask-box';
import { Stars } from '@/components/points-bits';
import { PublicShell } from '@/components/public-shell';
import { api } from '@/lib/api-client';
import { daysFromNow, describeTarget } from '@/lib/network';
import type { Paginated } from '@/lib/types';
import { useApi } from '@/lib/use-api';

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

/** Testimonials an admin chose to feature. Hidden when there are none. */
function FeaturedTestimonials() {
  const { data } = useApi(
    () =>
      api.get<{ items: TestimonialView[] }>('/v1/public/testimonials/featured', undefined, {
        auth: false,
      }),
    [],
  );
  if (!data || data.items.length === 0) return null;
  return (
    <section aria-labelledby="testimonials" className="mt-16">
      <h2 id="testimonials" className="text-xl font-semibold">
        What members say
      </h2>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {data.items.map((t) => (
          <li key={t.id}>
            <figure className="h-full rounded-[var(--radius-panel)] border border-line bg-surface p-4">
              <Stars rating={t.rating} />
              <blockquote className="mt-2 text-[15px]">“{t.text}”</blockquote>
              <figcaption className="mt-2 text-sm text-muted">
                {t.author.name} about {t.subject.name}
              </figcaption>
            </figure>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RecentAsks() {
  const { data } = useApi(
    () => api.get<Paginated<PublicAskView>>('/v1/public/asks', { pageSize: 4 }, { auth: false }),
    [],
  );
  if (!data || data.items.length === 0) return null;
  return (
    <section aria-labelledby="recent-asks" className="mt-16">
      <div className="flex items-end justify-between gap-3">
        <h2 id="recent-asks" className="text-xl font-semibold">
          Members are looking for
        </h2>
        <Link href="/asks" className="text-sm text-brand underline underline-offset-4">
          See all asks
        </Link>
      </div>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {data.items.map((ask) => (
          <li
            key={ask.id}
            className="rounded-[var(--radius-panel)] border border-line bg-surface p-4"
          >
            <p className="font-medium">{describeTarget(ask)}</p>
            <p className="mt-1 line-clamp-2 text-[15px] text-muted">{ask.purpose}</p>
            <p className="mt-2 text-sm text-muted">Open until {daysFromNow(ask.expiresAt)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function HomePage() {
  return (
    <PublicShell>
      <main className="mx-auto max-w-5xl px-4 pb-20 pt-10 sm:px-5 sm:pt-16">
        <h1 className="max-w-3xl text-[36px] font-bold leading-[1.08] tracking-tight sm:text-[56px]">
          Get introduced through people who already know them.
        </h1>
        <p className="mt-5 max-w-xl text-lg text-muted">
          A private referral network for business owners and professionals, whether you belong to
          BNI, Rotary, Lions, a trade association or no group at all.
        </p>
        <div className="mt-8 max-w-3xl">
          <MagicAskBox />
          <p className="mt-3 text-sm text-muted">
            Looking for a person?{' '}
            <Link className="text-brand underline underline-offset-4" href="/browse">
              Browse people in our members&apos; networks
            </Link>
          </p>
        </div>

        <RecentAsks />

        <div className="mt-16 grid gap-12 lg:grid-cols-2">
          <section aria-labelledby="how">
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
                      className="absolute bottom-0 left-[1.2rem] top-10 w-px bg-brand/40"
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
          <Leaderboard />
        </div>
        <FeaturedTestimonials />
      </main>
    </PublicShell>
  );
}
