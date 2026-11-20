import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReportButton } from '@/components/report-button';
import { api } from '@/lib/api-client';

describe('ReportButton', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    api.setAccessToken(null);
  });

  it('sends the chosen reason and thanks the member', async () => {
    const user = userEvent.setup();
    api.setAccessToken('token');
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
      async () =>
        new Response(JSON.stringify({ id: 'r1' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<ReportButton targetType="ASK" targetId="a1" what="this ask" />);

    await user.click(screen.getByRole('button', { name: 'Report' }));
    expect(screen.getByRole('dialog', { name: 'Report this ask' })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Fake or misleading' }));
    await user.type(screen.getByLabelText('Details (optional)'), 'Not a real company');
    await user.click(screen.getByRole('button', { name: 'Send report' }));

    expect(await screen.findByText(/Thank you/)).toBeInTheDocument();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/v1/reports');
    expect(JSON.parse(init!.body as string)).toEqual({
      targetType: 'ASK',
      targetId: 'a1',
      reason: 'FAKE',
      details: 'Not a real company',
    });
  });
});
