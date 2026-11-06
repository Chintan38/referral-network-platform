import type { LookupItem } from '@rnp/shared';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CompanyPicker } from '@/components/company-picker';
import { api } from '@/lib/api-client';

function respond(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function Harness({ onChange }: { onChange: (value: LookupItem | null) => void }) {
  const [value, setValue] = useState<LookupItem | null>(null);
  return (
    <>
      <label htmlFor="company">Company</label>
      <CompanyPicker
        id="company"
        value={value}
        allowCreate
        onChange={(next) => {
          setValue(next);
          onChange(next);
        }}
      />
    </>
  );
}

const lnt = {
  id: 'c1',
  name: 'Larsen & Toubro',
  slug: 'larsen-and-toubro',
  isVerified: true,
  industry: null,
  city: null,
  matchedAlias: 'L&T',
  score: 1,
};

describe('CompanyPicker', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    api.setAccessToken(null);
  });

  it('finds companies by alias and selects one with the keyboard', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => respond({ items: [lnt] }));
    vi.stubGlobal('fetch', fetchMock);
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    const input = screen.getByRole('combobox', { name: 'Company' });
    await user.type(input, 'L&T');
    expect(await screen.findByRole('option', { name: /Larsen & Toubro/ })).toBeInTheDocument();
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain('/v1/master/companies?q=L%26T');

    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith({ id: 'c1', name: 'Larsen & Toubro' });
    expect(screen.getByText('Larsen & Toubro')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /change company/i })).toBeInTheDocument();
  });

  it('adds a company that is not listed', async () => {
    api.setAccessToken('signed-in');
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
      url.startsWith('/v1/master/companies?')
        ? respond({ items: [] })
        : respond(
            { id: 'new1', name: 'Shah Engineering Works', isVerified: false, created: true },
            201,
          ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    await user.type(screen.getByRole('combobox', { name: 'Company' }), 'Shah Engineering Works');
    await user.click(await screen.findByRole('option', { name: /Add “Shah Engineering Works”/ }));
    expect(onChange).toHaveBeenCalledWith({ id: 'new1', name: 'Shah Engineering Works' });
    const post = fetchMock.mock.calls.find(
      ([, init]) => (init as RequestInit | undefined)?.method === 'POST',
    );
    expect(JSON.parse(String((post?.[1] as RequestInit).body))).toEqual({
      name: 'Shah Engineering Works',
    });
  });
});
