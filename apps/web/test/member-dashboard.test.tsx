import type { MemberDashboard as Dashboard } from '@rnp/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Donut } from '@/components/analytics/charts';
import { MemberDashboard } from '@/components/analytics/member-dashboard';

const days = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, '0')}`,
    views: i === n - 1 ? 3 : 0,
    uniqueVisitors: i === n - 1 ? 2 : 0,
    previousViews: 0,
  }));

const fixture: Dashboard = {
  range: {
    from: '2026-11-01',
    to: '2026-11-30',
    days: 30,
    previousFrom: '2026-10-02',
    previousTo: '2026-10-31',
  },
  generatedAt: '2026-11-30T10:00:00Z',
  kpis: [
    { key: 'cardViews', label: 'Card views', value: 120, previous: 100, change: 0.2 },
    { key: 'contactActions', label: 'Contact actions', value: 8, previous: 10, change: -0.2 },
    { key: 'inquiries', label: 'Inquiries', value: 2, previous: 0, change: null },
    { key: 'appointments', label: 'Appointments', value: 0, previous: 0, change: null },
    { key: 'referrals', label: 'Referrals', value: 1, previous: 1, change: 0 },
    { key: 'points', label: 'Points', value: 65, previous: 5, change: 12 },
  ],
  card: {
    daily: days(30),
    actions: {
      call_tap: 3,
      whatsapp_tap: 2,
      sms_tap: 0,
      email_tap: 1,
      directions_tap: 0,
      save_contact: 2,
    },
    otherTaps: { social: 1, website: 0, share: 1 },
    sources: { qr: 50, link: 60, nfc: 10 },
    devices: { mobile: 100, desktop: 20 },
    topCities: [{ city: 'Vadodara', views: 40 }],
    funnel: { views: 120, contactActions: 8, inquiries: 2, appointments: 0 },
  },
  communication: {
    calls: 3,
    whatsapp: 2,
    inquiries: 2,
    appointments: 0,
    messagesSent: 4,
    messagesReceived: 5,
    averageResponseSeconds: 1800,
  },
  referrals: {
    monthly: Array.from({ length: 12 }, (_, i) => ({
      month: `2026-${String(i + 1).padStart(2, '0')}`,
      given: i === 10 ? 1 : 0,
      received: 0,
    })),
    given: 1,
    received: 0,
    funnel: { matched: 2, accepted: 1, closed: 1 },
    businessClosed: 1,
    businessValue: 250000,
    successRate: 1,
    topPartners: [{ userId: 'u-2', name: 'Asha Asker', introductions: 1 }],
  },
  points: {
    earned: 65,
    daily: days(30).map((d) => ({ date: d.date, points: 0 })),
    byActivity: { INTRO_ACCEPTED: 5, BUSINESS_CLOSED: 50 },
    levelChanges: 0,
  },
  network: {
    connectionsAdded: 1,
    asksPosted: 0,
    asksMatched: 0,
    matchRate: null,
    matchesReceived: 1,
    profileCompleteness: { percent: 75, missing: ['Photo', 'Languages'] },
  },
  insights: {
    bestDay: 1,
    bestHour: 10,
    suggestions: [{ text: 'Post an Ask for the company you want to reach', href: '/my-asks' }],
    goals: [{ metric: 'card_view', label: 'Card views', target: 50, current: 120 }],
  },
};

const get = vi.fn();
const put = vi.fn();
const download = vi.fn();
vi.mock('@/lib/api-client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api-client')>();
  return {
    ...original,
    api: {
      get: (...a: unknown[]) => get(...a),
      put: (...a: unknown[]) => put(...a),
      download: (...a: unknown[]) => download(...a),
    },
  };
});

beforeAll(() => {
  // Recharts measures its container.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

beforeEach(() => {
  get.mockReset();
  put.mockReset();
  get.mockImplementation(async (path: string) => {
    if (path === '/v1/analytics/me/dashboard') return fixture;
    if (path === '/v1/analytics/me/preferences')
      return {
        weeklyReport: false,
        goals: fixture.insights.goals.map(({ metric, target }) => ({ metric, target })),
        lastReportAt: null,
      };
    if (path === '/v1/cards/me/leads')
      return {
        items: [
          {
            id: 'l1',
            name: 'Visitor One',
            email: 'one@example.com',
            phone: null,
            message: 'Need boxes',
            status: 'NEW',
            createdAt: '2026-11-20T10:00:00Z',
          },
          {
            id: 'l2',
            name: 'Visitor Two',
            email: null,
            phone: '+91 90000 00000',
            message: 'Call me',
            status: 'CLOSED',
            createdAt: '2026-11-21T10:00:00Z',
          },
        ],
      };
    if (path === '/v1/cards/me/appointments') return { items: [] };
    if (path === '/v1/testimonials/received') return { items: [] };
    if (path === '/v1/points/me')
      return {
        points: 65,
        monthlyPoints: 65,
        level: 'BRONZE',
        nextLevel: { level: 'SILVER', points: 100 },
        achievements: [],
        rankInCity: 3,
        byRule: [],
        rules: [{ rule: 'INTRO_ACCEPTED', points: 5 }],
      };
    throw new Error(`unexpected ${path}`);
  });
});

describe('member dashboard', () => {
  it('shows KPIs with the change in words and arrows, not colour alone', async () => {
    render(<MemberDashboard />);
    const views = (await screen.findByText('Card views', { selector: 'dt' })).parentElement!;
    expect(within(views).getByText('120')).toBeInTheDocument();
    expect(views).toHaveTextContent('+20%');
    expect(views).toHaveTextContent('up');
    const actions = screen.getByText('Contact actions', { selector: 'dt' }).parentElement!;
    expect(actions).toHaveTextContent('-20%');
    expect(actions).toHaveTextContent('down');
    expect(
      screen.getAllByText('Inquiries', { selector: 'dt' })[0]!.parentElement,
    ).toHaveTextContent('none before');
  });

  it('renders every section with tables behind the charts', async () => {
    render(<MemberDashboard />);
    for (const title of [
      'Card performance',
      'Inquiries and communication',
      'Referrals',
      'Testimonials',
      'Points',
      'Network',
      'Insights and goals',
    ]) {
      expect(await screen.findByRole('heading', { level: 2, name: title })).toBeInTheDocument();
    }
    const chart = screen
      .getByRole('heading', { name: 'Where visitors came from' })
      .closest('section')!;
    await userEvent.click(within(chart).getByRole('button', { name: 'Show table' }));
    expect(within(chart).getByRole('table')).toHaveTextContent('QR code');
    expect(screen.getByText('30 min')).toBeInTheDocument();
    expect(screen.getByText(/Mondays around 10 am/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Asha Asker' })).toHaveAttribute('href', '/people/u-2');
    expect(screen.getByRole('progressbar', { name: 'Card views' })).toHaveAttribute(
      'aria-valuenow',
      '120',
    );
  });

  it('filters inquiries and exports the range as CSV with the sign-in token', async () => {
    render(<MemberDashboard />);
    await screen.findByText('Visitor One');
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Filter by status' }),
      'CLOSED',
    );
    expect(screen.queryByText('Visitor One')).toBeNull();
    expect(screen.getByText('Visitor Two')).toBeInTheDocument();
    download.mockResolvedValue(undefined);
    await userEvent.click(screen.getAllByRole('button', { name: /CSV/ })[0]!);
    expect(download).toHaveBeenCalledWith(
      '/v1/analytics/me/export',
      expect.objectContaining({ from: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }),
      'dashboard.csv',
    );
  });

  it('asks for the chosen range and comparison', async () => {
    render(<MemberDashboard />);
    await screen.findByRole('heading', { level: 2, name: 'Referrals' });
    await userEvent.click(screen.getByRole('button', { name: '7 days' }));
    await waitFor(() => {
      const [, query] = get.mock.calls.filter((c) => c[0] === '/v1/analytics/me/dashboard').at(-1)!;
      expect(query).toMatchObject({ compare: true });
      expect(Date.parse(query.to) - Date.parse(query.from)).toBe(6 * 86_400_000);
    });
  });

  it('saves the weekly report setting', async () => {
    put.mockResolvedValue({ weeklyReport: true, goals: [], lastReportAt: null });
    render(<MemberDashboard />);
    await userEvent.click(await screen.findByRole('switch', { name: 'Weekly email report' }));
    expect(put).toHaveBeenCalledWith(
      '/v1/analytics/me/preferences',
      expect.objectContaining({ weeklyReport: true }),
    );
  });

  it('shows an error with a retry when the numbers cannot load', async () => {
    get.mockRejectedValue(new Error('down'));
    render(<MemberDashboard />);
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});

describe('donut', () => {
  it('folds small parts into Other and labels every part', () => {
    render(<Donut data={{ a: 10, b: 9, c: 8, d: 7, e: 6, f: 2, g: 1, zero: 0 }} />);
    expect(screen.getByText('Other')).toBeInTheDocument();
    expect(screen.queryByText('zero')).toBeNull();
    expect(screen.getByText('a').parentElement).toHaveTextContent('23%');
  });
});
