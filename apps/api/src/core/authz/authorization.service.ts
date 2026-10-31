import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import type { UserStatus } from '../../generated/prisma/client.js';
import type { Db } from '../database/prisma.js';
import { GLOBAL_SCOPE_TYPE, PRISMA, REDIS } from '../tokens.js';

const CACHE_TTL_SECONDS = 60;
const VERSION_KEY = 'authz:version';

export interface RoleGrant {
  key: string;
  scopeType: string;
  scopeId: string;
}

export interface ScopedPermission {
  permission: string;
  scopeType: string;
  scopeId: string;
}

export interface AuthzContext {
  userId: string;
  email: string;
  status: UserStatus;
  roles: RoleGrant[];
  /** Permissions granted platform-wide (GLOBAL scope). Empty unless the user is ACTIVE. */
  permissions: string[];
  /** Permissions granted for one scope only, for example one chapter. */
  scopedPermissions: ScopedPermission[];
}

export interface PermissionScope {
  scopeType: string;
  scopeId: string;
}

/**
 * Resolves what a user may do. Code asks for permissions (`can(user, 'ask.moderate')`), never
 * for role names. Contexts are cached in Redis and invalidated when roles, role permissions or
 * the user's status change.
 */
@Injectable()
export class AuthorizationService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  private userKey(userId: string): string {
    return `authz:user:${userId}`;
  }

  async getContext(userId: string): Promise<AuthzContext | null> {
    const version = (await this.redis.get(VERSION_KEY)) ?? '0';
    const cached = await this.redis.get(this.userKey(userId));
    if (cached) {
      const parsed = JSON.parse(cached) as { v: string; ctx: AuthzContext };
      if (parsed.v === version) return parsed.ctx;
    }
    const ctx = await this.compute(userId);
    if (ctx) {
      await this.redis.set(
        this.userKey(userId),
        JSON.stringify({ v: version, ctx }),
        'EX',
        CACHE_TTL_SECONDS,
      );
    }
    return ctx;
  }

  private async compute(userId: string): Promise<AuthzContext | null> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        status: true,
        userRoles: {
          where: { deletedAt: null, role: { deletedAt: null } },
          select: {
            scopeType: true,
            scopeId: true,
            role: {
              select: {
                key: true,
                rolePermissions: {
                  where: { deletedAt: null, permission: { deletedAt: null } },
                  select: { permission: { select: { key: true } } },
                },
              },
            },
          },
        },
      },
    });
    if (!user) return null;

    const roles: RoleGrant[] = [];
    const global = new Set<string>();
    const scoped: ScopedPermission[] = [];
    for (const grant of user.userRoles) {
      roles.push({ key: grant.role.key, scopeType: grant.scopeType, scopeId: grant.scopeId });
      for (const rp of grant.role.rolePermissions) {
        if (grant.scopeType === GLOBAL_SCOPE_TYPE) {
          global.add(rp.permission.key);
        } else {
          scoped.push({
            permission: rp.permission.key,
            scopeType: grant.scopeType,
            scopeId: grant.scopeId,
          });
        }
      }
    }
    const active = user.status === 'ACTIVE';
    return {
      userId: user.id,
      email: user.email,
      status: user.status,
      roles,
      permissions: active ? [...global].sort() : [],
      scopedPermissions: active ? scoped : [],
    };
  }

  async can(userId: string, permission: string, scope?: PermissionScope): Promise<boolean> {
    const ctx = await this.getContext(userId);
    return ctx ? this.contextCan(ctx, permission, scope) : false;
  }

  contextCan(ctx: AuthzContext, permission: string, scope?: PermissionScope): boolean {
    if (ctx.status !== 'ACTIVE') return false;
    if (ctx.permissions.includes(permission)) return true;
    if (!scope) return false;
    return ctx.scopedPermissions.some(
      (p) =>
        p.permission === permission &&
        p.scopeType === scope.scopeType &&
        p.scopeId === scope.scopeId,
    );
  }

  async invalidateUser(userId: string): Promise<void> {
    await this.redis.del(this.userKey(userId));
  }

  /** Invalidates every cached context (role permissions changed). */
  async invalidateAll(): Promise<void> {
    await this.redis.incr(VERSION_KEY);
  }
}
