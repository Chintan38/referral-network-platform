import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
  origin: string | null;
  /** The browser asked not to be tracked (DNT: 1 or Sec-GPC: 1). */
  doNotTrack: boolean;
  /**
   * Visitor city when the reverse proxy adds one (X-Geo-City, CF-IPCity or X-Vercel-IP-City).
   * No IP address lookup is done by the API.
   */
  city: string | null;
}

function header(request: Request, name: string): string | null {
  const value = request.headers[name];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function cityFrom(request: Request): string | null {
  const raw =
    header(request, 'x-geo-city') ??
    header(request, 'cf-ipcity') ??
    header(request, 'x-vercel-ip-city');
  if (!raw) return null;
  let city = raw;
  try {
    city = decodeURIComponent(raw);
  } catch {
    // Keep the raw value.
  }
  city = city
    .replace(/[^\p{L}\p{N} .'-]/gu, '')
    .trim()
    .slice(0, 80);
  return city || null;
}

export function readRequestMeta(request: Request): RequestMeta {
  const userAgent = request.headers['user-agent'];
  const origin = request.headers.origin;
  return {
    // Express resolves X-Forwarded-For according to the `trust proxy` setting.
    ip: request.ip ?? null,
    userAgent: typeof userAgent === 'string' ? userAgent.slice(0, 512) : null,
    origin: typeof origin === 'string' ? origin : null,
    doNotTrack: header(request, 'dnt') === '1' || header(request, 'sec-gpc') === '1',
    city: cityFrom(request),
  };
}

/** Injects { ip, userAgent, origin } of the current request. */
export const ReqMeta = createParamDecorator((_data: unknown, ctx: ExecutionContext) =>
  readRequestMeta(ctx.switchToHttp().getRequest<Request>()),
);
