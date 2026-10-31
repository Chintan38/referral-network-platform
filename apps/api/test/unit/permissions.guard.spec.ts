import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import type { AuthzContext } from '../../src/core/authz/authorization.service.js';
import { REQUIRED_PERMISSIONS_KEY, type AuthUser } from '../../src/core/authz/decorators.js';
import { PermissionsGuard } from '../../src/core/authz/permissions.guard.js';
import { ApiError } from '../../src/core/http/api-error.js';

function contextFor(required: string[] | undefined, auth: AuthUser | undefined): ExecutionContext {
  const handler = () => undefined;
  if (required) Reflect.defineMetadata(REQUIRED_PERMISSIONS_KEY, required, handler);
  class Controller {}
  return {
    getType: () => 'http',
    getHandler: () => handler,
    getClass: () => Controller,
    switchToHttp: () => ({ getRequest: () => ({ auth }) }),
  } as unknown as ExecutionContext;
}

function user(status: AuthzContext['status'], permissions: string[]): AuthUser {
  return {
    userId: 'u1',
    sessionId: 's1',
    context: {
      userId: 'u1',
      email: 'u@example.com',
      status,
      roles: [],
      permissions,
      scopedPermissions: [],
    },
  };
}

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (error) {
    return error instanceof ApiError ? error.code : 'OTHER';
  }
  return undefined;
}

describe('PermissionsGuard', () => {
  const guard = new PermissionsGuard(new Reflector());

  it('allows routes without permission requirements', () => {
    expect(guard.canActivate(contextFor(undefined, undefined))).toBe(true);
  });

  it('requires authentication for protected routes', () => {
    expect(codeOf(() => guard.canActivate(contextFor(['user.read'], undefined)))).toBe(
      'UNAUTHENTICATED',
    );
  });

  it('checks permissions, never role names', () => {
    expect(guard.canActivate(contextFor(['user.read'], user('ACTIVE', ['user.read'])))).toBe(true);
    expect(
      codeOf(() =>
        guard.canActivate(contextFor(['user.read', 'user.manage'], user('ACTIVE', ['user.read']))),
      ),
    ).toBe('PERMISSION_DENIED');
  });

  it('reports pending approval separately', () => {
    expect(
      codeOf(() => guard.canActivate(contextFor(['user.read'], user('PENDING_APPROVAL', [])))),
    ).toBe('ACCOUNT_PENDING_APPROVAL');
  });
});
