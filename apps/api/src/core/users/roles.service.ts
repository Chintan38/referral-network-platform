import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { AuthorizationService } from '../authz/authorization.service.js';
import type { Db } from '../database/prisma.js';
import { EventBus } from '../events/event-bus.service.js';
import { ApiError } from '../http/api-error.js';
import type { RequestMeta } from '../http/request-meta.js';
import { GLOBAL_SCOPE_ID, GLOBAL_SCOPE_TYPE, PRISMA } from '../tokens.js';

export const SUPER_ADMIN_ROLE = 'SUPER_ADMIN';

export interface RoleScope {
  scopeType: string;
  scopeId: string;
}

const GLOBAL_SCOPE: RoleScope = { scopeType: GLOBAL_SCOPE_TYPE, scopeId: GLOBAL_SCOPE_ID };

/** Role grants and role permissions. */
@Injectable()
export class RolesService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly events: EventBus,
    private readonly audit: AuditService,
    private readonly authz: AuthorizationService,
  ) {}

  private async roleOrThrow(roleKey: string) {
    const role = await this.db.role.findUnique({ where: { key: roleKey } });
    if (!role)
      throw new ApiError(HttpStatus.NOT_FOUND, 'ROLE_NOT_FOUND', `Role ${roleKey} not found`);
    return role;
  }

  async grant(
    userId: string,
    roleKey: string,
    actorUserId: string | null,
    scope: RoleScope = GLOBAL_SCOPE,
    meta: Partial<RequestMeta> = {},
  ): Promise<void> {
    const role = await this.roleOrThrow(roleKey);
    const user = await this.db.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) throw new ApiError(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND', 'User not found');

    await this.db.$transaction(async (tx) => {
      await tx.userRole.upsert({
        where: {
          userId_roleId_scopeType_scopeId: {
            userId,
            roleId: role.id,
            scopeType: scope.scopeType,
            scopeId: scope.scopeId,
          },
        },
        create: { userId, roleId: role.id, ...scope, grantedById: actorUserId },
        update: { deletedAt: null, grantedById: actorUserId },
      });
      await this.audit.record(
        {
          actorUserId,
          action: 'user.role_granted',
          entityType: 'user',
          entityId: userId,
          metadata: { roleKey, ...scope },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
        tx,
      );
      await this.events.publish(
        tx,
        'user.role_granted',
        { userId, roleKey, ...scope },
        { actorUserId, aggregateType: 'user', aggregateId: userId },
      );
    });
    await this.authz.invalidateUser(userId);
  }

  async revoke(
    userId: string,
    roleKey: string,
    actorUserId: string,
    scope: RoleScope = GLOBAL_SCOPE,
    meta: Partial<RequestMeta> = {},
  ): Promise<void> {
    const role = await this.roleOrThrow(roleKey);
    await this.db.$transaction(async (tx) => {
      // Serialise super-admin removals so two admins cannot remove each other at the same time.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('rnp:super-admin-guard'))`;
      const grant = await tx.userRole.findFirst({
        where: { userId, roleId: role.id, scopeType: scope.scopeType, scopeId: scope.scopeId },
      });
      if (!grant)
        throw new ApiError(
          HttpStatus.NOT_FOUND,
          'GRANT_NOT_FOUND',
          'The user does not have this role',
        );

      if (roleKey === SUPER_ADMIN_ROLE && scope.scopeType === GLOBAL_SCOPE_TYPE) {
        const remaining = await tx.userRole.count({
          where: {
            roleId: role.id,
            scopeType: GLOBAL_SCOPE_TYPE,
            userId: { not: userId },
            user: { status: 'ACTIVE', deletedAt: null },
          },
        });
        if (remaining === 0) {
          throw new ApiError(
            HttpStatus.CONFLICT,
            'LAST_SUPER_ADMIN',
            'At least one active Super Admin must remain',
          );
        }
      }
      await tx.userRole.update({ where: { id: grant.id }, data: { deletedAt: new Date() } });
      await this.audit.record(
        {
          actorUserId,
          action: 'user.role_revoked',
          entityType: 'user',
          entityId: userId,
          metadata: { roleKey, ...scope },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
        tx,
      );
      await this.events.publish(
        tx,
        'user.role_revoked',
        { userId, roleKey, ...scope },
        { actorUserId, aggregateType: 'user', aggregateId: userId },
      );
    });
    await this.authz.invalidateUser(userId);
  }

  async listRoles() {
    const roles = await this.db.role.findMany({
      orderBy: { key: 'asc' },
      select: {
        id: true,
        key: true,
        name: true,
        description: true,
        isSystem: true,
        rolePermissions: {
          where: { deletedAt: null, permission: { deletedAt: null } },
          select: { permission: { select: { key: true } } },
        },
        _count: { select: { userRoles: { where: { deletedAt: null } } } },
      },
    });
    return roles.map((role) => ({
      id: role.id,
      key: role.key,
      name: role.name,
      description: role.description,
      isSystem: role.isSystem,
      locked: role.key === SUPER_ADMIN_ROLE,
      memberCount: role._count.userRoles,
      permissions: role.rolePermissions.map((rp) => rp.permission.key).sort(),
    }));
  }

  async listPermissions() {
    return this.db.permission.findMany({
      orderBy: [{ moduleKey: 'asc' }, { key: 'asc' }],
      select: { key: true, description: true, moduleKey: true },
    });
  }

  /**
   * Replaces the permissions of a role. SUPER_ADMIN is locked: it always holds every
   * permission so the platform can never lock itself out.
   */
  async setRolePermissions(
    roleKey: string,
    permissionKeys: string[],
    actorUserId: string,
    meta: Partial<RequestMeta> = {},
  ): Promise<void> {
    if (roleKey === SUPER_ADMIN_ROLE) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'ROLE_LOCKED',
        'Super Admin permissions cannot be changed',
      );
    }
    const role = await this.roleOrThrow(roleKey);
    const wanted = [...new Set(permissionKeys)];
    const permissions = await this.db.permission.findMany({
      where: { key: { in: wanted } },
      select: { id: true, key: true },
    });
    const unknown = wanted.filter((key) => !permissions.some((p) => p.key === key));
    if (unknown.length > 0) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'PERMISSION_UNKNOWN', 'Unknown permissions', {
        unknown,
      });
    }

    await this.db.$transaction(async (tx) => {
      const current = await tx.rolePermission.findMany({
        where: { roleId: role.id },
        select: { id: true, permission: { select: { key: true } } },
      });
      const currentKeys = current.map((rp) => rp.permission.key);
      const removed = current.filter((rp) => !wanted.includes(rp.permission.key));
      const added = permissions.filter((p) => !currentKeys.includes(p.key));

      if (removed.length > 0) {
        await tx.rolePermission.updateMany({
          where: { id: { in: removed.map((rp) => rp.id) } },
          data: { deletedAt: new Date() },
        });
      }
      for (const permission of added) {
        await tx.rolePermission.upsert({
          where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
          create: { roleId: role.id, permissionId: permission.id },
          update: { deletedAt: null },
        });
      }
      await this.audit.record(
        {
          actorUserId,
          action: 'role.permissions_changed',
          entityType: 'role',
          entityId: role.id,
          metadata: {
            roleKey,
            added: added.map((p) => p.key),
            removed: removed.map((rp) => rp.permission.key),
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
        tx,
      );
    });
    await this.authz.invalidateAll();
  }
}
