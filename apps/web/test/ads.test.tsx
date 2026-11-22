import type { AdView, AdsReport, AdvertiserView, AdPlacementView } from '@rnp/shared';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminAdsPage from '@/app/(app)/admin/ads/page';
import { AdSlot } from '@/components/ads/ad-slot';

const auth = { status: 'authenticated' as string, permissions: new Set<string>(['ads.manage']) };
vi.mock('@/lib/auth', () => ({
  useAuth: () => ({ status: auth.status, can: (p: string) => auth.permissions.has(p), me: null }),
}));

const get = vi.fn();
const patch = vi.fn();
vi.mock('@/lib/api-client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api-client')>();
  return {
    ...original,
    api: {
      get: (...a: unknown[]) => get(...a),
      patch: (...a: unknown[]) => patch(...a),
      post: vi.fn(),
      request: vi.fn(),
    },
  };
});
vi.mock('@/lib/lookups', () => ({
  useLookups: () => ({ lookups: { cities: [], businessCategories: [] } }),
}));

beforeEach(() => {
  get.mockReset();
  patch.mockReset();
  auth.status = 'authenticated';
});

describe('AdSlot', () => {
  it('shows served ads labelled Sponsored with a sponsored click link', async () => {
    get.mockResolvedValue({
      items: [
        {
          id: 'a1',
          title: 'Visit Shah Pharma',
          body: 'Generic medicines',
          imageUrl: null,
          ctaLabel: 'Shop now',
          advertiser: 'Shah Pharma',
          clickUrl: '/v1/public/ads/a1/click?t=x',
        },
      ],
    });
    render(<AdSlot placement="dashboard" />);
    const link = await screen.findByRole('link', { name: /Visit Shah Pharma/ });
    expect(link).toHaveAttribute('href', '/v1/public/ads/a1/click?t=x');
    expect(link).toHaveAttribute('rel', 'sponsored noopener');
    expect(screen.getByText('Sponsored · Shah Pharma')).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/v1/public/ads', { placement: 'dashboard' }, { auth: true });
  });

  it('renders nothing when the ads module is off', async () => {
    get.mockRejectedValue(new Error('404'));
    auth.status = 'guest';
    const { container } = render(<AdSlot placement="browse" />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(get.mock.calls[0]?.[2]).toEqual({ auth: false });
    expect(container).toBeEmptyDOMElement();
  });
});

describe('admin ads page', () => {
  const ad: AdView = {
    id: 'ad1',
    advertiserId: 'adv1',
    advertiserName: 'Shah Pharma',
    title: 'Visit Shah Pharma',
    body: '',
    imageFileId: null,
    imageUrl: null,
    targetUrl: 'https://example.com',
    ctaLabel: 'Learn more',
    placements: ['dashboard'],
    targeting: { audience: 'everyone', cityIds: [], categoryIds: [], groupIds: [] },
    status: 'ACTIVE',
    startsAt: '2026-11-01T00:00:00Z',
    endsAt: null,
    weight: 1,
    frequencyCap: 3,
    pricing: 'CPM',
    ratePaise: 10_000,
    impressions: 2000,
    clicks: 50,
    createdAt: '2026-11-01T00:00:00Z',
  };
  const advertiser = { id: 'adv1', name: 'Shah Pharma', isActive: true, ads: 1 } as AdvertiserView;
  const placement: AdPlacementView = {
    id: 'p1',
    key: 'dashboard',
    name: 'Member dashboard',
    description: 'Below the dashboard',
    maxAds: 1,
    isActive: true,
  };
  const report: AdsReport = {
    range: { from: '2026-11-01', to: '2026-11-30' },
    totals: { impressions: 2000, clicks: 50, ctr: 0.025, revenuePaise: 20_000 },
    byAd: [
      {
        id: 'ad1',
        title: 'Visit Shah Pharma',
        advertiser: 'Shah Pharma',
        status: 'ACTIVE',
        pricing: 'CPM',
        impressions: 2000,
        clicks: 50,
        ctr: 0.025,
        revenuePaise: 20_000,
      },
    ],
    byPlacement: [
      { placement: 'dashboard', name: 'Member dashboard', impressions: 2000, clicks: 50 },
    ],
    daily: [{ date: '2026-11-30', impressions: 2000, clicks: 50 }],
  };

  beforeEach(() => {
    get.mockImplementation(async (path: string) => {
      if (path === '/v1/admin/ads') return { items: [ad] };
      if (path === '/v1/admin/ad-advertisers') return { items: [advertiser] };
      if (path === '/v1/admin/ad-placements') return { items: [placement] };
      if (path === '/v1/admin/ads/report') return report;
      return { items: [] };
    });
  });

  it('lists ads with their counts and pauses one', async () => {
    patch.mockResolvedValue({});
    render(<AdminAdsPage />);
    expect(await screen.findByText(/2,000 impressions/)).toBeInTheDocument();
    expect(screen.getByText(/CTR 2\.5%/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(patch).toHaveBeenCalledWith('/v1/admin/ads/ad1', { status: 'PAUSED' });
  });

  it('shows the performance report with revenue', async () => {
    render(<AdminAdsPage />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Performance' }));
    expect(await screen.findByText('Ad revenue (before GST)')).toBeInTheDocument();
    expect(screen.getAllByText('₹200.00')).toHaveLength(2);
    expect(screen.getByText('2.50%')).toBeInTheDocument();
  });

  it('is hidden without the ads permission', () => {
    auth.permissions = new Set();
    render(<AdminAdsPage />);
    expect(screen.queryByRole('tab', { name: 'Ads' })).not.toBeInTheDocument();
    auth.permissions = new Set(['ads.manage']);
  });
});
