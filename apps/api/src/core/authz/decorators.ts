import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthzContext } from './authorization.service.js';

export const IS_PUBLIC_KEY = 'rnp:public';
export const REQUIRED_PERMISSIONS_KEY = 'rnp:required-permissions';

/** The route works without authentication. A valid token, if sent, is still read. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Every listed permission is required (checked against GLOBAL grants). */
export const RequirePermission = (...permissions: string[]) =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);

export interface AuthUser {
  userId: string;
  sessionId: string;
  context: AuthzContext;
}

export type AuthenticatedRequest = Request & { auth?: AuthUser };

/** Injects the authenticated user ({ userId, sessionId, context }). */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
  return request.auth;
});
