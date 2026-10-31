import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiError } from '../http/api-error.js';
import { REQUIRED_PERMISSIONS_KEY, type AuthenticatedRequest } from './decorators.js';

/** Enforces @RequirePermission(...). Runs after JwtAuthGuard. */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const required = this.reflector.getAllAndOverride<string[] | undefined>(
      REQUIRED_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required || required.length === 0) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const auth = request.auth;
    if (!auth) throw new ApiError(HttpStatus.UNAUTHORIZED, 'UNAUTHENTICATED', 'Sign in required');
    if (auth.context.status === 'PENDING_APPROVAL') {
      throw new ApiError(
        HttpStatus.FORBIDDEN,
        'ACCOUNT_PENDING_APPROVAL',
        'Your account is waiting for approval',
      );
    }
    const missing = required.filter((permission) => !auth.context.permissions.includes(permission));
    if (missing.length > 0) {
      throw new ApiError(HttpStatus.FORBIDDEN, 'PERMISSION_DENIED', 'You do not have permission', {
        missing,
      });
    }
    return true;
  }
}
