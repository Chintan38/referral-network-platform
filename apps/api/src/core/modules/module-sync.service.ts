import { Inject, Injectable, Logger } from '@nestjs/common';
import { SYSTEM_ROLE_KEYS, type ModuleManifest, type SystemRoleKey } from '@rnp/plugin-sdk';
import { Prisma } from '../../generated/prisma/client.js';
import { AuthorizationService } from '../authz/authorization.service.js';
import type { Db, Tx } from '../database/prisma.js';
import { PRISMA } from '../tokens.js';
import { ModuleRegistry } from './module-registry.service.js';

const SYSTEM_ROLES: Record<SystemRoleKey, { name: string; description: string }> = {
  SUPER_ADMIN: {
    name: 'Super Admin',
    description: 'Full control of the platform, including settings, plans, payments and admins.',
  },
  ADMIN: {
    name: 'Admin',
    description: 'Moderation, verification, master data and support.',
  },
  USER: {
    name: 'User',
    description: 'Member features: gives, asks, introductions, groups and digital card.',
  },
};

/**
 * Writes the registered manifests to the database at startup:
 * system roles, module rows, permissions (granted to default roles only when first created,
 * and always to SUPER_ADMIN), missing settings rows and message templates that were not
 * customised. Runs under a Postgres advisory lock so API and worker processes can start together.
 */
@Injectable()
export class ModuleSyncService {
  private readonly logger = new Logger(ModuleSyncService.name);

  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly registry: ModuleRegistry,
    private readonly authz: AuthorizationService,
  ) {}

  async sync(): Promise<void> {
    const problems = this.registry.dependencyProblems();
    if (problems.length > 0) throw new Error(`Module dependency problems: ${problems.join('; ')}`);

    await this.db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('rnp:module-sync'))`;
        const roleIds = await this.syncRoles(tx);
        for (const manifest of this.registry.list()) {
          await this.syncModule(tx, manifest);
          await this.syncPermissions(tx, manifest, roleIds);
          await this.syncSettings(tx, manifest);
          await this.syncTemplates(tx, manifest);
        }
      },
      { timeout: 60_000 },
    );

    this.registry.invalidate();
    await this.authz.invalidateAll();
    this.logger.log(`Synced ${this.registry.list().length} modules`);
  }

  private async syncRoles(tx: Tx): Promise<Map<SystemRoleKey, string>> {
    const ids = new Map<SystemRoleKey, string>();
    for (const key of SYSTEM_ROLE_KEYS) {
      const role = await tx.role.upsert({
        where: { key },
        create: { key, ...SYSTEM_ROLES[key], isSystem: true },
        update: { deletedAt: null },
        select: { id: true },
      });
      ids.set(key, role.id);
    }
    return ids;
  }

  private async syncModule(tx: Tx, manifest: Readonly<ModuleManifest>): Promise<void> {
    const snapshot = JSON.parse(JSON.stringify(manifest)) as Prisma.InputJsonValue;
    await tx.systemModule.upsert({
      where: { key: manifest.key },
      create: {
        key: manifest.key,
        name: manifest.name,
        version: manifest.version,
        kind: manifest.kind,
        isRequired: manifest.required,
        enabled: manifest.enabledByDefault || manifest.required,
        manifest: snapshot,
      },
      update: {
        name: manifest.name,
        version: manifest.version,
        kind: manifest.kind,
        isRequired: manifest.required,
        manifest: snapshot,
        lastSyncedAt: new Date(),
        deletedAt: null,
        ...(manifest.required ? { enabled: true } : {}),
      },
    });
  }

  private async syncPermissions(
    tx: Tx,
    manifest: Readonly<ModuleManifest>,
    roleIds: Map<SystemRoleKey, string>,
  ): Promise<void> {
    for (const def of manifest.permissions) {
      const existing = await tx.permission.findFirst({
        where: { key: def.key, deletedAt: undefined },
        select: { id: true },
      });
      if (existing) {
        await tx.permission.update({
          where: { id: existing.id },
          data: { description: def.description, moduleKey: manifest.key, deletedAt: null },
        });
        continue;
      }
      const created = await tx.permission.create({
        data: { key: def.key, description: def.description, moduleKey: manifest.key },
        select: { id: true },
      });
      const grantTo = new Set<SystemRoleKey>([...def.defaultRoles, 'SUPER_ADMIN']);
      await tx.rolePermission.createMany({
        data: [...grantTo].map((roleKey) => ({
          roleId: roleIds.get(roleKey) as string,
          permissionId: created.id,
        })),
        skipDuplicates: true,
      });
    }
    // SUPER_ADMIN always holds every permission.
    const superAdminId = roleIds.get('SUPER_ADMIN') as string;
    const all = await tx.permission.findMany({ select: { id: true } });
    await tx.rolePermission.createMany({
      data: all.map((p) => ({ roleId: superAdminId, permissionId: p.id })),
      skipDuplicates: true,
    });
    await tx.rolePermission.updateMany({
      where: { roleId: superAdminId, deletedAt: { not: null } },
      data: { deletedAt: null },
    });
  }

  private async syncSettings(tx: Tx, manifest: Readonly<ModuleManifest>): Promise<void> {
    for (const def of manifest.settings) {
      const existing = await tx.setting.findFirst({
        where: { key: def.key, deletedAt: undefined },
        select: { id: true },
      });
      if (existing) {
        await tx.setting.update({
          where: { id: existing.id },
          data: { moduleKey: manifest.key, isSecret: Boolean(def.secret), deletedAt: null },
        });
        continue;
      }
      await tx.setting.create({
        data: {
          key: def.key,
          moduleKey: manifest.key,
          isSecret: Boolean(def.secret),
          value:
            def.secret || def.default === null
              ? Prisma.DbNull
              : (def.default as Prisma.InputJsonValue),
        },
      });
    }
  }

  private async syncTemplates(tx: Tx, manifest: Readonly<ModuleManifest>): Promise<void> {
    for (const def of manifest.messageTemplates) {
      const where = {
        key_channel_locale: { key: def.key, channel: def.channel, locale: def.locale },
      };
      const existing = await tx.messageTemplate.findUnique({
        where: { ...where, deletedAt: undefined },
        select: { id: true, isCustomized: true },
      });
      const content = {
        subject: def.subject ?? null,
        bodyText: def.bodyText,
        bodyHtml: def.bodyHtml ?? null,
        variables: [...def.variables],
      };
      if (!existing) {
        await tx.messageTemplate.create({
          data: {
            key: def.key,
            channel: def.channel,
            locale: def.locale,
            moduleKey: manifest.key,
            ...content,
          },
        });
      } else if (!existing.isCustomized) {
        await tx.messageTemplate.update({
          where: { id: existing.id },
          data: { ...content, moduleKey: manifest.key, deletedAt: null },
        });
      } else {
        await tx.messageTemplate.update({
          where: { id: existing.id },
          data: { variables: [...def.variables], moduleKey: manifest.key, deletedAt: null },
        });
      }
    }
  }
}
