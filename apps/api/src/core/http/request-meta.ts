import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
  origin: string | null;
}

export function readRequestMeta(request: Request): RequestMeta {
  const userAgent = request.headers['user-agent'];
  const origin = request.headers.origin;
  return {
    // Express resolves X-Forwarded-For according to the `trust proxy` setting.
    ip: request.ip ?? null,
    userAgent: typeof userAgent === 'string' ? userAgent.slice(0, 512) : null,
    origin: typeof origin === 'string' ? origin : null,
  };
}

/** Injects { ip, userAgent, origin } of the current request. */
export const ReqMeta = createParamDecorator((_data: unknown, ctx: ExecutionContext) =>
  readRequestMeta(ctx.switchToHttp().getRequest<Request>()),
);
