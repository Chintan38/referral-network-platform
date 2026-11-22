/**
 * Browser API client.
 *
 * - The access token lives only in memory (never in localStorage).
 * - The refresh token is an httpOnly cookie scoped to /v1/auth; the browser sends it on
 *   POST /v1/auth/refresh. Refreshes are single-flight per tab.
 * - A request that fails with an expired or invalid access token is refreshed and retried once.
 */

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

type Query = Record<string, string | number | boolean | undefined | null>;

export interface RequestOptions {
  body?: unknown;
  /** Multipart body; the browser sets the content type with its boundary. */
  form?: FormData;
  query?: Query;
  /** Attach the access token and refresh on expiry. Default true. */
  auth?: boolean;
}

interface TokenResponse {
  accessToken: string;
  expiresIn: number;
}

const RETRYABLE_AUTH_CODES = new Set(['TOKEN_EXPIRED', 'TOKEN_INVALID', 'UNAUTHENTICATED']);

function buildUrl(baseUrl: string, path: string, query?: Query): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const qs = search.toString();
  return `${baseUrl}${path}${qs ? `?${qs}` : ''}`;
}

async function parseError(response: Response): Promise<ApiRequestError> {
  const body = (await response.json().catch(() => null)) as {
    code?: string;
    message?: string;
    details?: Record<string, unknown>;
  } | null;
  return new ApiRequestError(
    response.status,
    body?.code ?? `HTTP_${response.status}`,
    body?.message ?? response.statusText ?? 'Request failed',
    body?.details,
  );
}

export class ApiClient {
  private accessToken: string | null = null;
  private refreshing: Promise<boolean> | null = null;
  /** Called when the session cannot be refreshed (signed out elsewhere, expired, blocked). */
  onSessionLost: (() => void) | null = null;

  constructor(
    private readonly baseUrl = '',
    private readonly fetchImpl: typeof fetch = (...args) => fetch(...args),
  ) {}

  setAccessToken(token: string | null): void {
    this.accessToken = token;
  }

  getAccessToken(): string | null {
    return this.accessToken;
  }

  /** Exchanges the refresh cookie for a new access token. Returns false when signed out. */
  refresh(): Promise<boolean> {
    if (!this.refreshing) {
      this.refreshing = this.doRefresh().finally(() => {
        this.refreshing = null;
      });
    }
    return this.refreshing;
  }

  private async doRefresh(attempt = 0): Promise<boolean> {
    const response = await this.fetchImpl(`${this.baseUrl}/v1/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { accept: 'application/json' },
    });
    if (response.ok) {
      const data = (await response.json()) as TokenResponse;
      this.accessToken = data.accessToken;
      return true;
    }
    const error = await parseError(response);
    if (error.code === 'REFRESH_SUPERSEDED' && attempt === 0) {
      // Another tab rotated the cookie at the same moment; the browser now holds the new one.
      await new Promise((resolve) => setTimeout(resolve, 250));
      return this.doRefresh(1);
    }
    this.accessToken = null;
    return false;
  }

  async request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    const auth = options.auth ?? true;
    if (auth && !this.accessToken) await this.refresh();

    const send = () =>
      this.fetchImpl(buildUrl(this.baseUrl, path, options.query), {
        method,
        credentials: 'include',
        headers: {
          accept: 'application/json',
          ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(auth && this.accessToken ? { authorization: `Bearer ${this.accessToken}` } : {}),
        },
        ...(options.form
          ? { body: options.form }
          : options.body !== undefined
            ? { body: JSON.stringify(options.body) }
            : {}),
      });

    let response = await send();
    if (response.status === 401 && auth) {
      const error = await parseError(response.clone());
      if (RETRYABLE_AUTH_CODES.has(error.code) && (await this.refresh())) {
        response = await send();
      }
      if (response.status === 401) {
        this.accessToken = null;
        this.onSessionLost?.();
      }
    }
    if (!response.ok) throw await parseError(response);
    if (response.status === 204) return undefined as T;
    const text = await response.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  get<T>(path: string, query?: Query, options: Omit<RequestOptions, 'query' | 'body'> = {}) {
    return this.request<T>('GET', path, { ...options, query });
  }

  post<T>(path: string, body?: unknown, options: Omit<RequestOptions, 'body'> = {}) {
    return this.request<T>('POST', path, { ...options, body });
  }

  patch<T>(path: string, body?: unknown) {
    return this.request<T>('PATCH', path, { body });
  }

  put<T>(path: string, body?: unknown) {
    return this.request<T>('PUT', path, { body });
  }

  delete<T>(path: string) {
    return this.request<T>('DELETE', path);
  }

  /**
   * Downloads a file from an authenticated endpoint (CSV, PDF) and saves it in the browser.
   * A plain link cannot be used: the access token is only in memory.
   */
  async download(path: string, query?: Query, fallbackName = 'download'): Promise<void> {
    if (!this.accessToken) await this.refresh();
    const send = () =>
      this.fetchImpl(buildUrl(this.baseUrl, path, query), {
        credentials: 'include',
        headers: this.accessToken ? { authorization: `Bearer ${this.accessToken}` } : {},
      });
    let response = await send();
    if (response.status === 401 && (await this.refresh())) response = await send();
    if (!response.ok) throw await parseError(response);
    const disposition = response.headers.get('content-disposition') ?? '';
    const name = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? fallbackName;
    const url = URL.createObjectURL(await response.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** Sends one file as multipart/form-data in the field "file" (PUT, authenticated). */
  upload<T>(path: string, file: Blob, filename = 'upload') {
    const form = new FormData();
    form.append('file', file, filename);
    return this.request<T>('PUT', path, { form });
  }
}

export const api = new ApiClient();
