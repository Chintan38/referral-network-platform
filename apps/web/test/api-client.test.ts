import { describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiRequestError } from '@/lib/api-client';

function json(status: number, body: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('ApiClient', () => {
  it('refreshes once and retries when the access token expired', async () => {
    const calls: string[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const auth = (init?.headers as Record<string, string>)?.authorization ?? 'none';
      calls.push(`${init?.method} ${url} ${auth}`);
      if (url === '/v1/auth/refresh')
        return json(200, { accessToken: 'new-token', expiresIn: 900 });
      if (auth === 'Bearer old-token')
        return json(401, { code: 'TOKEN_EXPIRED', message: 'expired' });
      return json(200, { ok: true });
    });
    const client = new ApiClient('', fetchMock as unknown as typeof fetch);
    client.setAccessToken('old-token');

    await expect(client.get('/v1/me')).resolves.toEqual({ ok: true });
    expect(calls).toEqual([
      'GET /v1/me Bearer old-token',
      'POST /v1/auth/refresh none',
      'GET /v1/me Bearer new-token',
    ]);
  });

  it('shares one refresh between parallel requests', async () => {
    let refreshes = 0;
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/v1/auth/refresh') {
        refreshes += 1;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return json(200, { accessToken: 'token', expiresIn: 900 });
      }
      return json(200, { url });
    });
    const client = new ApiClient('', fetchMock as unknown as typeof fetch);
    await Promise.all([client.get('/v1/a'), client.get('/v1/b'), client.get('/v1/c')]);
    expect(refreshes).toBe(1);
  });

  it('retries a superseded refresh once (another tab rotated the cookie)', async () => {
    const responses = [
      json(401, { code: 'REFRESH_SUPERSEDED', message: 'parallel' }),
      json(200, { accessToken: 'token-2', expiresIn: 900 }),
    ];
    const fetchMock = vi.fn(async () => responses.shift()!);
    const client = new ApiClient('', fetchMock as unknown as typeof fetch);
    await expect(client.refresh()).resolves.toBe(true);
    expect(client.getAccessToken()).toBe('token-2');
  });

  it('reports a lost session and throws structured errors', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url === '/v1/auth/refresh'
        ? json(401, { code: 'REFRESH_INVALID', message: 'Please sign in again' })
        : json(401, { code: 'UNAUTHENTICATED', message: 'Sign in required' }),
    );
    const client = new ApiClient('', fetchMock as unknown as typeof fetch);
    const lost = vi.fn();
    client.onSessionLost = lost;

    const error = await client.get('/v1/me').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect((error as ApiRequestError).code).toBe('UNAUTHENTICATED');
    expect(lost).toHaveBeenCalled();
  });

  it('sends JSON bodies and query strings and returns undefined for 204', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') return new Response(null, { status: 204 });
      return json(200, { url, body: init?.body });
    });
    const client = new ApiClient('', fetchMock as unknown as typeof fetch);
    const res = await client.get<{ url: string }>(
      '/v1/x',
      { a: 1, b: '', c: undefined, d: 'q r' },
      { auth: false },
    );
    expect(res.url).toBe('/v1/x?a=1&d=q+r');
    const posted = await client.post<{ body: string }>(
      '/v1/y',
      { email: 'a@b.c' },
      { auth: false },
    );
    expect(JSON.parse(posted.body)).toEqual({ email: 'a@b.c' });
    client.setAccessToken('t');
    await expect(client.delete('/v1/z')).resolves.toBeUndefined();
  });
});
