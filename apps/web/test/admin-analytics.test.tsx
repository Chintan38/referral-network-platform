import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  cardContentSchema,
  type AdminAnalyticsOverview,
  type AdminGroupReport,
  type CardTheme,
  type PublicCardView,
} from '@rnp/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminAnalyticsPage from '@/app/(app)/admin/analytics/page';
import { CardRenderer, countsVisits } from '@/components/card/card-renderer';

vi.mock('qrcode', () => ({ toDataURL: () => Promise.resolve('data:image/png;base64,AAAA') }));

const permissions = new Set<string>();
vi.mock('@/lib/auth', () => ({
  useAuth: () => ({ can: (p: string) => permissions.has(p), status: 'authenticated', me: null }),
}));

const get = vi.fn();
const download = vi.fn();
vi.mock('@/lib/api-client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api-client')>();
  return {
    ...original,
    api: { get: (...a: unknown[]) => get(...a), download: (...a: unknown[]) => download(...a) },
  };
});
vi.mock('@/lib/lookups', () => ({ useLookups: () => ({ lookups: { cities: [] } }) }));

const day = (date: string) => ({ date, registered: 1, active: 3 });
const overview: AdminAnalyticsOverview = {
  range: { from: '2026-11-29', to: '2026-11-30', days: 2 },
  generatedAt: '2026-11-30T10:00:00Z',
  users: {
    registered: 2,
    activeLastDay: 3,
    averageDailyActive: 3,
    monthlyActive: 10,
    stickiness: 0.3,
    daily: [day('2026-11-29'), day('2026-11-30')],
  },
  network: {
    asks: 4,
    asksMatched: 3,
    matchRate: 0.75,
    introductions: 2,
    introsCompleted: 2,
    successRate: 0.5,
    deals: 1,
    businessValue: 150000,
    messages: 9,
    daily: [
      { date: '2026-11-29', asks: 2, introductions: 1, deals: 0 },
      { date: '2026-11-30', asks: 2, introductions: 1, deals: 1 },
    ],
  },
  cards: { views: 40, contactActions: 6, leads: 2, appointments: 1, daily: [] },
  engagement: { testimonials: 1, points: 80, connections: 5 },
};
const group: AdminGroupReport = {
  range: { from: '2026-11-01', to: '2026-11-30', days: 30 },
  scope: {
    groupId: 'g1',
    groupName: 'BNI',
    cityId: null,
    cityName: null,
    chapterId: null,
    chapterName: null,
  },
  totals: {
    members: 2,
    activeMembers: 2,
    asks: 1,
    referralsGiven: 1,
    referralsReceived: 1,
    deals: 2,
    businessValue: 300000,
    cardViews: 4,
    leads: 1,
    testimonials: 0,
    points: 60,
  },
  chapters: [
    {
      chapterId: 'c1',
      chapterName: 'Titans',
      cityName: 'Vadodara',
      members: 1,
      activeMembers: 1,
      asks: 0,
      referralsGiven: 1,
      referralsReceived: 0,
      deals: 1,
      businessValue: 150000,
      cardViews: 4,
      leads: 1,
      testimonials: 0,
      points: 55,
    },
  ],
};

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

beforeEach(() => {
  permissions.clear();
  get.mockReset();
  download.mockReset();
  download.mockResolvedValue(undefined);
  get.mockImplementation(async (p: string) => {
    if (p === '/v1/admin/analytics/overview') return overview;
    if (p === '/v1/admin/analytics/groups') return group;
    if (p === '/v1/master/groups')
      return {
        items: [
          {
            id: 'g1',
            name: 'BNI',
            slug: 'bni',
            website: null,
            logoUrl: null,
            cities: [
              {
                id: 'gc',
                city: { id: 'v', name: 'Vadodara' },
                chapters: [{ id: 'c1', name: 'Titans' }],
              },
            ],
          },
        ],
      };
    if (p === '/v1/public/leaderboard') return { items: [] };
    if (p === '/v1/admin/stats')
      return {
        users: { pendingApproval: 2, blocked: 1 },
        moderation: { openReports: 3 },
        support: { openTickets: 4 },
      };
    throw new Error(`unexpected ${p}`);
  });
});

describe('admin analytics page', () => {
  it('is only for members with the platform analytics permission', () => {
    render(<AdminAnalyticsPage />);
    expect(screen.getByRole('heading', { name: 'No access' })).toBeInTheDocument();
  });

  it('shows platform numbers and queues, without exports for admins', async () => {
    permissions.add('analytics.platform');
    permissions.add('admin.stats');
    render(<AdminAnalyticsPage />);
    expect(await screen.findByText('75%')).toBeInTheDocument();
    expect(screen.getByText('Stickiness').parentElement).toHaveTextContent('30%');
    expect(screen.getByText('Open reports').parentElement).toHaveTextContent('3');
    expect(screen.queryByRole('button', { name: /Export CSV/ })).toBeNull();
  });

  it('reports a chosen group per chapter, with exports for super admins', async () => {
    permissions.add('analytics.platform');
    permissions.add('analytics.export');
    render(<AdminAnalyticsPage />);
    await screen.findByText('75%');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Group' }), 'g1');
    const table = await screen.findByRole('table', { name: 'Figures per chapter' });
    expect(within(table).getByText('Titans')).toBeInTheDocument();
    const exports = screen.getAllByRole('button', { name: /Export CSV/ });
    expect(exports).toHaveLength(2);
    for (const button of exports) await userEvent.click(button);
    expect(download.mock.calls.map((c) => c[1].report)).toEqual(['overview', 'groups']);
    expect(download.mock.calls[1]![1]).toMatchObject({ groupId: 'g1' });
  });
});

describe('visit counting on a public card', () => {
  const THEMES = path.resolve(import.meta.dirname, '../../api/src/modules/cards/themes');
  const theme = JSON.parse(readFileSync(path.join(THEMES, 'classic.json'), 'utf8'))
    .theme as CardTheme;
  const view = (privacy: { analytics: boolean; visitorOptOut: boolean }): PublicCardView => ({
    username: 'asha',
    url: 'https://cards.example/u/asha',
    content: cardContentSchema.parse({ displayName: 'Asha', privacy }),
    files: {},
    theme,
    owner: {
      badges: [],
      level: null,
      points: null,
      verified: false,
      rating: null,
      testimonials: [],
    },
    demo: false,
  });

  it('respects the owner switching counting off', () => {
    expect(countsVisits(view({ analytics: false, visitorOptOut: false }))).toBe(false);
    expect(countsVisits(view({ analytics: true, visitorOptOut: false }))).toBe(true);
  });

  it('lets visitors opt out when the owner offers it', async () => {
    window.localStorage.clear();
    const v = view({ analytics: true, visitorOptOut: true });
    render(<CardRenderer view={v} />);
    const box = await screen.findByRole('checkbox', {
      name: 'Do not count my visits to this card',
    });
    expect(countsVisits(v)).toBe(true);
    await userEvent.click(box);
    expect(countsVisits(v)).toBe(false);
    // Opting out only applies where the owner offers it.
    expect(countsVisits(view({ analytics: true, visitorOptOut: false }))).toBe(true);
  });
});
