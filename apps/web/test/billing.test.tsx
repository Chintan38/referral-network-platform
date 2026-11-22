import { gstBreakdown, type OrderView, type QuoteView } from '@rnp/shared';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CheckoutPage from '@/app/(app)/checkout/page';
import { TaxLines } from '@/components/billing/billing-bits';
import { PayOrder } from '@/components/billing/pay-order';
import { ApiClient } from '@/lib/api-client';

vi.mock('qrcode', () => ({ toDataURL: () => Promise.resolve('data:image/png;base64,AAAA') }));

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams('plan=pro-monthly'),
}));
vi.mock('@/lib/auth', () => ({
  useAuth: () => ({ me: { profile: { fullName: 'Asha Mehta' } }, can: () => false }),
}));

const post = vi.fn();
vi.mock('@/lib/api-client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/api-client')>();
  return { ...original, api: { post: (...a: unknown[]) => post(...a), request: vi.fn() } };
});

const tax = (couponPaise = 0, state = '24') =>
  gstBreakdown({
    subtotalPaise: 49_900,
    discountPaise: couponPaise,
    gstRate: 18,
    sellerState: '24',
    buyerState: state,
  });

beforeEach(() => {
  post.mockReset();
  push.mockReset();
});

describe('GST lines', () => {
  it('shows CGST and SGST within the state and IGST across states', () => {
    const { rerender } = render(<TaxLines tax={tax()} />);
    expect(screen.getByText('CGST 9%')).toBeInTheDocument();
    expect(screen.getByText('SGST 9%')).toBeInTheDocument();
    expect(screen.getByText('Total').nextSibling).toHaveTextContent('588.82');
    rerender(<TaxLines tax={tax(10_000, '27')} couponCode="FLAT100" />);
    expect(screen.getByText('IGST 18%')).toBeInTheDocument();
    expect(screen.getByText('Discount (FLAT100)')).toBeInTheDocument();
    expect(screen.getByText('Total').nextSibling).toHaveTextContent('470.82');
  });
});

describe('checkout', () => {
  const quote = (coupon: QuoteView['coupon'], discount = 0): QuoteView => ({
    item: {
      type: 'PLAN',
      key: 'pro-monthly',
      name: 'Pro (monthly)',
      description: 'Premium themes',
    },
    tax: tax(discount),
    coupon,
    providers:
      discount >= 49_900
        ? [{ key: 'free', label: 'Free', description: 'Nothing to pay' }]
        : [
            {
              key: 'manual',
              label: 'Bank transfer, UPI, cash or cheque',
              description: 'Pay directly',
            },
          ],
  });

  it('applies a coupon, checks billing details and places the order', async () => {
    post.mockImplementation(async (path: string, body: { couponCode?: string }) => {
      if (path === '/v1/payments/quote') {
        return body.couponCode === 'LAUNCH100'
          ? quote(
              { code: 'LAUNCH100', ok: true, message: 'Coupon applied: this purchase is free' },
              49_900,
            )
          : quote(null);
      }
      if (path === '/v1/payments/orders') return { id: 'o1' };
      throw new Error(path);
    });
    render(<CheckoutPage />);
    expect(await screen.findByText('Pro (monthly)')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Bank transfer/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    await userEvent.type(screen.getByRole('textbox', { name: 'Coupon code' }), 'launch100');
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByText('Coupon applied: this purchase is free')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Free/ })).toHaveAttribute('aria-checked', 'true');

    await userEvent.type(screen.getByLabelText('GSTIN (optional)'), '27AAPFU0939F1ZV');
    await userEvent.click(screen.getByRole('button', { name: 'Get it free' }));
    expect(await screen.findByText(/another state/)).toBeInTheDocument();
    expect(post).not.toHaveBeenCalledWith('/v1/payments/orders', expect.anything());

    await userEvent.clear(screen.getByLabelText('GSTIN (optional)'));
    await userEvent.click(screen.getByRole('button', { name: 'Get it free' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/billing/orders/o1'));
    expect(post).toHaveBeenCalledWith('/v1/payments/orders', {
      itemType: 'PLAN',
      itemKey: 'pro-monthly',
      billing: { name: 'Asha Mehta', state: '24' },
      provider: 'free',
      couponCode: 'LAUNCH100',
    });
  });
});

describe('manual payment', () => {
  const order: OrderView = {
    id: 'o1',
    number: 'ORD-2026-000001',
    itemType: 'PLAN',
    itemKey: 'pro-monthly',
    description: 'Pro (monthly) plan',
    status: 'PENDING',
    provider: 'manual',
    tax: tax(),
    couponCode: null,
    billing: { name: 'Asha', state: '24' },
    payments: [
      {
        id: 'p0',
        provider: 'manual',
        method: 'UPI',
        amountPaise: 58_882,
        status: 'REJECTED',
        reference: 'UTR1',
        screenshotUrl: null,
        note: null,
        rejectionReason: 'No such UTR',
        createdAt: '2026-11-21T10:00:00Z',
        reviewedAt: '2026-11-21T11:00:00Z',
      },
    ],
    invoiceNumber: null,
    paidAt: null,
    createdAt: '2026-11-21T09:00:00Z',
    next: {
      type: 'manual',
      instructions: 'HDFC Bank, A/c 1234',
      upi: { id: 'rnp@okhdfc', name: 'RNP', url: 'upi://pay?pa=rnp%40okhdfc&am=588.82' },
      methods: ['BANK_TRANSFER', 'UPI', 'CASH', 'CHEQUE'],
    },
  };

  it('shows instructions and a rejected attempt, and sends the reference', async () => {
    const done = vi.fn();
    post.mockResolvedValue({ ...order, status: 'AWAITING_APPROVAL' });
    render(<PayOrder order={order} onDone={done} />);
    expect(screen.getByText('HDFC Bank, A/c 1234')).toBeInTheDocument();
    expect(screen.getByText(/No such UTR/)).toBeInTheDocument();
    expect(screen.getByText('rnp@okhdfc')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Paid by'), 'CHEQUE');
    await userEvent.type(screen.getByLabelText('Cheque number'), '000123');
    await userEvent.click(screen.getByRole('button', { name: 'I have paid' }));
    expect(post).toHaveBeenCalledWith('/v1/payments/orders/o1/manual', {
      method: 'CHEQUE',
      reference: '000123',
    });
    await waitFor(() => expect(done).toHaveBeenCalled());
  });
});

describe('authenticated downloads', () => {
  it('sends the access token, refreshes once and saves the file under its name', async () => {
    const calls: Array<{ url: string; auth: string | undefined }> = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      const auth = (init?.headers as Record<string, string> | undefined)?.authorization;
      calls.push({ url, auth });
      if (url.endsWith('/v1/auth/refresh'))
        return new Response(JSON.stringify({ accessToken: 'fresh', expiresIn: 900 }), {
          status: 200,
        });
      if (auth !== 'Bearer fresh')
        return new Response(JSON.stringify({ code: 'TOKEN_EXPIRED' }), { status: 401 });
      return new Response('%PDF-1.4', {
        status: 200,
        headers: { 'content-disposition': 'attachment; filename="INV-2026-27-00001.pdf"' },
      });
    }) as unknown as typeof fetch;
    const client = new ApiClient('', fetchImpl);
    client.setAccessToken('stale');
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    await client.download('/v1/billing/me/invoices/i1/pdf');
    expect(calls.map((c) => c.auth)).toEqual(['Bearer stale', undefined, 'Bearer fresh']);
    const anchor = click.mock.contexts[0] as HTMLAnchorElement;
    expect(anchor.download).toBe('INV-2026-27-00001.pdf');
    click.mockRestore();
  });
});

describe('revenue page', () => {
  it('shows totals, subscriptions and churn for super admins', async () => {
    vi.resetModules();
    vi.doMock('@/lib/auth', () => ({ useAuth: () => ({ can: () => true }) }));
    const get = vi.fn().mockResolvedValue({
      range: { from: '2026-04-01', to: '2026-11-22' },
      totals: {
        orders: 3,
        grossPaise: 318_246,
        taxablePaise: 269_700,
        gstPaise: 48_546,
        discountPaise: 0,
        refundedPaise: 19_900,
        netPaise: 249_800,
      },
      byItem: [
        {
          itemType: 'PLAN',
          itemKey: 'pro-monthly',
          label: 'Pro (monthly)',
          orders: 2,
          taxablePaise: 99_800,
          grossPaise: 117_764,
        },
      ],
      byProvider: [{ provider: 'manual', orders: 3, grossPaise: 318_246 }],
      monthly: [
        { month: '2026-11', taxablePaise: 269_700, gstPaise: 48_546, refundedPaise: 19_900 },
      ],
      subscriptions: {
        activePaid: 4,
        trialing: 1,
        byPlan: [{ planKey: 'pro-monthly', name: 'Pro (monthly)', active: 4 }],
        mrrPaise: 199_600,
        newInRange: 5,
        churnedInRange: 1,
        churnRate: 0.2,
      },
    });
    vi.doMock('@/lib/api-client', async (importOriginal) => {
      const original = await importOriginal<typeof import('@/lib/api-client')>();
      return { ...original, api: { get } };
    });
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    const { default: RevenuePage } = await import('@/app/(app)/superadmin/revenue/page');
    render(<RevenuePage />);
    expect(await screen.findByText('Revenue before GST')).toBeInTheDocument();
    expect(screen.getByText('Net revenue').parentElement).toHaveTextContent('2,498');
    expect(screen.getByText('Churn rate').parentElement).toHaveTextContent('20.0%');
    expect(screen.getByText('Monthly recurring revenue').parentElement).toHaveTextContent('1,996');
    expect(get.mock.calls[0]![1]).toMatchObject({ from: expect.stringMatching(/-04-01$/) });
    vi.doUnmock('@/lib/auth');
    vi.doUnmock('@/lib/api-client');
  });
});
