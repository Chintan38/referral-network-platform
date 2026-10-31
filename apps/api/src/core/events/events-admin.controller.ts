import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { ConsumptionStatus } from '../../generated/prisma/enums.js';
import { AuditService } from '../audit/audit.service.js';
import { CurrentUser, RequirePermission, type AuthUser } from '../authz/decorators.js';
import { CORE_MODULE_KEY, corePermissions } from '../core.manifest.js';
import type { Db } from '../database/prisma.js';
import { ApiError } from '../http/api-error.js';
import { pageArgs, PageQueryDto } from '../http/pagination.js';
import { ReqMeta, type RequestMeta } from '../http/request-meta.js';
import { ModuleScope } from '../modules/module-scope.decorator.js';
import { PRISMA } from '../tokens.js';
import { OutboxRelay } from './outbox-relay.service.js';

export class ConsumptionQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: ConsumptionStatus })
  @IsOptional()
  @IsEnum(ConsumptionStatus)
  status?: ConsumptionStatus;
}

@ApiTags('admin: events')
@ApiBearerAuth()
@ModuleScope(CORE_MODULE_KEY)
@Controller('admin/events')
export class EventsAdminController {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly relay: OutboxRelay,
    private readonly audit: AuditService,
  ) {}

  @RequirePermission(corePermissions.eventRead)
  @Get('consumptions')
  async list(@Query() query: ConsumptionQueryDto) {
    const where = query.status ? { status: query.status } : {};
    const [items, total, counts] = await Promise.all([
      this.db.eventConsumption.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        ...pageArgs(query),
        include: {
          event: {
            select: { name: true, occurredAt: true, aggregateType: true, aggregateId: true },
          },
        },
      }),
      this.db.eventConsumption.count({ where }),
      this.db.eventConsumption.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    return {
      items,
      page: query.page,
      pageSize: query.pageSize,
      total,
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
    };
  }

  @RequirePermission(corePermissions.eventManage)
  @Post('consumptions/:id/retry')
  @HttpCode(HttpStatus.ACCEPTED)
  async retry(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    const ok = await this.relay.retry(id);
    if (!ok) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'NOT_RETRYABLE',
        'Only failed deliveries can be retried',
      );
    }
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'event.retried',
      entityType: 'event_consumption',
      entityId: id,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    return { status: 'queued' };
  }
}
