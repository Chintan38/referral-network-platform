import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDate, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { RequirePermission } from '../authz/decorators.js';
import { CORE_MODULE_KEY, corePermissions } from '../core.manifest.js';
import { PageQueryDto } from '../http/pagination.js';
import { ModuleScope } from '../modules/module-scope.decorator.js';
import { AuditService } from './audit.service.js';

export class AuditQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: 'Action prefix, for example "user." or "auth.login"' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  action?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  actorUserId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  entityType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  entityId?: string;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;
}

@ApiTags('admin: audit')
@ApiBearerAuth()
@ModuleScope(CORE_MODULE_KEY)
@Controller('admin/audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @RequirePermission(corePermissions.auditRead)
  @Get()
  search(@Query() query: AuditQueryDto) {
    return this.audit.search(query);
  }
}
