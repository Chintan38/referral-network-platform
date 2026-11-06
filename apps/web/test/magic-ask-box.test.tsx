import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MagicAskBox } from '@/components/magic-ask-box';
import { readPendingClaim } from '@/lib/magic-claim';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ status: 'anonymous' }) }));

function respond(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const parsed = {
  company: { id: 'c1', name: 'Larsen & Toubro' },
  department: { id: 'd1', name: 'Purchase and Procurement' },
  seniorityLevel: { id: 's1', name: 'Manager', rank: 50 },
};

describe('MagicAskBox', () => {
  beforeEach(() => {
    localStorage.clear();
    push.mockReset();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows only the count and keeps the search for after sign-in', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async () =>
      respond({
        query: 'Purchase manager at L&T',
        parsed,
        matchCount: 2,
        strength: 'strong',
        claimToken: 'token-1234567890-abcdefghij',
        claimExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<MagicAskBox />);

    await user.type(screen.getByLabelText('Who do you need to reach?'), 'Purchase manager at L&T');
    await user.click(screen.getByRole('button', { name: /find who can help/i }));

    expect(
      await screen.findByText(/Good news! We found 2 members who can help/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Purchase and Procurement, Manager or above, at Larsen & Toubro · Strong match/,
      ),
    ).toBeInTheDocument();
    expect(readPendingClaim()?.token).toBe('token-1234567890-abcdefghij');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/v1/public/magic-ask');
    expect(JSON.parse(String(init.body))).toEqual({ query: 'Purchase manager at L&T' });

    await user.click(screen.getByRole('button', { name: 'Sign in to connect' }));
    expect(push).toHaveBeenCalledWith('/login?next=%2Fmy-asks%2Fclaim');
  });

  it('explains when nobody matches yet or the company is unknown', async () => {
    const user = userEvent.setup();
    const answers = [
      {
        query: 'x',
        parsed,
        matchCount: 0,
        strength: 'none',
        claimToken: 't'.repeat(30),
        claimExpiresAt: new Date(Date.now() + 1e7).toISOString(),
      },
      {
        query: 'y',
        parsed: null,
        matchCount: 0,
        strength: 'none',
        claimToken: null,
        claimExpiresAt: null,
      },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => respond(answers.shift())),
    );
    render(<MagicAskBox />);
    const input = screen.getByLabelText('Who do you need to reach?');

    await user.type(input, 'Purchase manager at L&T');
    await user.click(screen.getByRole('button', { name: /find who can help/i }));
    expect(await screen.findByText(/No match yet/)).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, 'Someone at Qwxzy');
    await user.click(screen.getByRole('button', { name: /find who can help/i }));
    expect(await screen.findByText(/could not find that company/)).toBeInTheDocument();
  });
});
