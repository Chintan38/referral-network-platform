import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiError } from '../http/api-error.js';
import { AccessTokenService } from './access-token.service.js';
import { AuthorizationService } from './authorization.service.js';
import { IS_PUBLIC_KEY, type AuthenticatedRequest } from './decorators.js';

/**
 * Authenticates `Authorization: Bearer <access token>`.
 * Non-public routes require a valid token of a user who is not blocked.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: AccessTokenService,
    private readonly authz: AuthorizationService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers.authorization;
    const token =
      typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7).trim() : null;

    if (!token) {
      if (isPublic) return true;
      throw new ApiError(HttpStatus.UNAUTHORIZED, 'UNAUTHENTICATED', 'Sign in required');
    }

    let payload;
    try {
      payload = this.tokens.verify(token);
    } catch (error) {
      if (isPublic) return true;
      const expired = (error as Error).name === 'TokenExpiredError';
      throw new ApiError(
        HttpStatus.UNAUTHORIZED,
        expired ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID',
        expired ? 'Access token expired' : 'Invalid access token',
      );
    }

    const ctx = await this.authz.getContext(payload.sub);
    if (!ctx || ctx.status === 'BLOCKED') {
      if (isPublic) return true;
      throw new ApiError(
        HttpStatus.UNAUTHORIZED,
        ctx ? 'ACCOUNT_BLOCKED' : 'UNAUTHENTICATED',
        ctx ? 'This account is blocked' : 'Sign in required',
      );
    }
    request.auth = { userId: payload.sub, sessionId: payload.sid, context: ctx };
    return true;
  }
}
