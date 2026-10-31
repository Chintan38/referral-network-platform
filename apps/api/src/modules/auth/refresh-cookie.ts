import type { CookieOptions, Response } from 'express';
import type { Env } from '../../core/index.js';

/** The refresh cookie is only sent to /v1/auth endpoints. */
export const REFRESH_COOKIE_PATH = '/v1/auth';

function options(env: Env, maxAgeMs?: number): CookieOptions {
  return {
    httpOnly: true,
    secure: env.AUTH_COOKIE_SECURE,
    sameSite: 'lax',
    path: REFRESH_COOKIE_PATH,
    ...(maxAgeMs !== undefined ? { maxAge: maxAgeMs } : {}),
  };
}

export function setRefreshCookie(res: Response, env: Env, token: string, expiresAt: Date): void {
  res.cookie(
    env.AUTH_COOKIE_NAME,
    token,
    options(env, Math.max(0, expiresAt.getTime() - Date.now())),
  );
}

export function clearRefreshCookie(res: Response, env: Env): void {
  res.clearCookie(env.AUTH_COOKIE_NAME, options(env));
}
