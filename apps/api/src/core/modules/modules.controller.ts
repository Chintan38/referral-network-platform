import { Body, Controller, Get, HttpStatus, Inject, Param, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { AuditService } from '../audit/audit.service.js';
import { CurrentUser, RequirePermission, type AuthUser } from '../authz/decorators.js';
import { CORE_MODULE_KEY, corePermissions } from '../core.manifest.js';
import type { Db } from '../database/prisma.js';
import { EventBus } from '../events/event-bus.service.js';
import { ApiError } from '../http/api-error.js';
import { ReqMeta, type RequestMeta } from '../http/request-meta.js';
import { PRISMA } from '../tokens.js';
import { ModuleScope } from './module-scope.decorator.js';
import { ModuleRegistry } from './module-registry.service.js';

export class ToggleModuleDto {
  @ApiProperty()
  @IsBoolean()
  enabled!: boolean;
}

@ApiTags('admin: modules')
@ApiBearerAuth()
@ModuleScope(CORE_MODULE_KEY)
@Controller('admin/modules')
export class ModulesController {
  constructor(
    private readonly registry: ModuleRegistry,
    @Inject(PRISMA) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly events: EventBus,
  ) {}

  private async describe() {
    const items = [];
    for (const manifest of this.registry.list()) {
      const flagged = await this.registry.isFlaggedEnabled(manifest.key);
      const active = await this.registry.isEnabled(manifest.key);
      items.push({
        key: manifest.key,
        name: manifest.name,
        version: manifest.version,
        description: manifest.description,
        kind: manifest.kind,
        pluginType: manifest.pluginType ?? null,
        required: manifest.required,
        enabled: flagged,
        active,
        inactiveReason:
          flagged && !active
            ? `Requires: ${manifest.dependencies.map((d) => d.key).join(', ')}`
            : null,
        dependencies: manifest.dependencies,
        permissions: manifest.permissions.map((p) => p.key),
        routes: manifest.routes.length,
        settings: manifest.settings.length,
        ui: manifest.ui.map((u) => ({ id: u.id, slot: u.slot, label: u.label })),
        migrations: manifest.migrations,
        tables: manifest.tables,
        events: manifest.events,
        dependents: this.registry
          .list()
          .filter((m) => m.dependencies.some((d) => d.key === manifest.key))
          .map((m) => m.key),
      });
    }
    return { items };
  }

  @RequirePermission(corePermissions.moduleRead)
  @Get()
  list() {
    return this.describe();
  }

  @RequirePermission(corePermissions.moduleManage)
  @Patch(':key')
  async toggle(
    @Param('key') key: string,
    @Body() body: ToggleModuleDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    const manifest = this.registry.get(key);
    if (!manifest) throw new ApiError(HttpStatus.NOT_FOUND, 'MODULE_NOT_FOUND', 'Module not found');
    if (manifest.required && !body.enabled) {
      throw new ApiError(HttpStatus.CONFLICT, 'MODULE_REQUIRED', 'This module cannot be disabled');
    }
    await this.db.$transaction(async (tx) => {
      await tx.systemModule.update({ where: { key }, data: { enabled: body.enabled } });
      await this.audit.record(
        {
          actorUserId: actor.userId,
          action: body.enabled ? 'module.enabled' : 'module.disabled',
          entityType: 'module',
          entityId: key,
          metadata: { version: manifest.version },
          ip: meta.ip,
          userAgent: meta.userAgent,
        },
        tx,
      );
      await this.events.publish(
        tx,
        'module.toggled',
        { moduleKey: key, enabled: body.enabled },
        { actorUserId: actor.userId, aggregateType: 'module', aggregateId: key },
      );
    });
    this.registry.invalidate();
    return this.describe();
  }
}
