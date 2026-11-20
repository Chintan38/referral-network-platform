import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import {
  REPORT_REASONS,
  REPORT_STATUSES,
  TICKET_CATEGORIES,
  TICKET_STATUSES,
  type AdminStats,
  type ReportReason,
  type ReportStatus,
  type TicketCategory,
  type TicketStatus,
} from '@rnp/shared';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { NETWORK_RELATIONS, type NetworkRelations } from '../../contracts/index.js';
import {
  CurrentUser,
  ModuleScope,
  PageQueryDto,
  ReqMeta,
  RequirePermission,
  UsersService,
  type AuthUser,
  type RequestMeta,
} from '../../core/index.js';
import { ADMIN_MODULE_KEY, adminPermissions } from './admin.manifest.js';
import { AnnouncementsService } from './announcements.service.js';
import { ReportsService } from './reports.service.js';
import { SupportService } from './support.service.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

class CreateReportDto {
  @ApiProperty({
    example: 'ASK',
    description: 'ASK, MESSAGE, TESTIMONIAL, BROWSE_LISTING or MEMBER',
  })
  @IsString()
  @MaxLength(40)
  targetType!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(64)
  targetId!: string;

  @ApiProperty({ enum: REPORT_REASONS })
  @IsIn(REPORT_REASONS)
  reason!: ReportReason;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  details?: string;
}

class ReportQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: REPORT_STATUSES, default: 'OPEN' })
  @IsOptional()
  @IsIn(REPORT_STATUSES)
  status?: ReportStatus;
}

class ResolveReportDto {
  @ApiProperty({ enum: ['UPHELD', 'DISMISSED'] })
  @IsIn(['UPHELD', 'DISMISSED'])
  outcome!: 'UPHELD' | 'DISMISSED';

  @ApiPropertyOptional({ description: 'Recorded in the audit log' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiPropertyOptional({ description: 'Upheld only: hide or close the content' })
  @IsOptional()
  @IsBoolean()
  takeDown?: boolean;

  @ApiPropertyOptional({ description: 'Upheld only: apply the spam penalty to the owner' })
  @IsOptional()
  @IsBoolean()
  penalize?: boolean;
}

class TakeDownDto {
  @ApiProperty({ example: 'Advertising in an ask' })
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

class CreateAnnouncementDto {
  @ApiProperty({ example: 'New: group spaces' })
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(150)
  title!: string;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(2000)
  body!: string;

  @ApiPropertyOptional({ description: 'Shown more prominently' })
  @IsOptional()
  @IsBoolean()
  important?: boolean;

  @ApiPropertyOptional({ description: 'Default: now' })
  @IsOptional()
  @IsISO8601()
  startsAt?: string;

  @ApiPropertyOptional({ description: 'Default: until removed' })
  @IsOptional()
  @IsISO8601()
  endsAt?: string;
}

class OpenTicketDto {
  @ApiProperty({ example: 'I cannot add my chapter' })
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(150)
  subject!: string;

  @ApiProperty({ enum: TICKET_CATEGORIES })
  @IsIn(TICKET_CATEGORIES)
  category!: TicketCategory;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(4000)
  body!: string;
}

class TicketMessageDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  body!: string;
}

class TicketQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: TICKET_STATUSES, default: 'OPEN' })
  @IsOptional()
  @IsIn(TICKET_STATUSES)
  status?: TicketStatus;
}

class TicketStatusDto {
  @ApiProperty({ enum: ['OPEN', 'CLOSED'] })
  @IsIn(['OPEN', 'CLOSED'])
  status!: 'OPEN' | 'CLOSED';
}

@ApiTags('reports')
@ApiBearerAuth()
@ModuleScope(ADMIN_MODULE_KEY)
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: CreateReportDto) {
    return this.reports.create(user.userId, body);
  }
}

@ApiTags('admin: moderation')
@ApiBearerAuth()
@ModuleScope(ADMIN_MODULE_KEY)
@Controller('admin')
export class AdminModerationController {
  constructor(private readonly reports: ReportsService) {}

  @RequirePermission(adminPermissions.moderate)
  @Get('reports')
  list(@Query() query: ReportQueryDto) {
    return this.reports.list(query);
  }

  @RequirePermission(adminPermissions.moderate)
  @Post('reports/:id/resolve')
  @HttpCode(HttpStatus.OK)
  resolve(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ResolveReportDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.reports.resolve(actor.userId, id, body, meta);
  }

  @RequirePermission(adminPermissions.moderate)
  @Get('moderation/types')
  types() {
    return { items: this.reports.types() };
  }

  @RequirePermission(adminPermissions.moderate)
  @Get('moderation/:type/recent')
  async recent(@Param('type') type: string) {
    return { items: await this.reports.recent(type) };
  }

  @RequirePermission(adminPermissions.moderate)
  @Post('moderation/:type/:id/take-down')
  @HttpCode(HttpStatus.NO_CONTENT)
  async takeDown(
    @CurrentUser() actor: AuthUser,
    @Param('type') type: string,
    @Param('id') id: string,
    @Body() body: TakeDownDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.reports.takeDown(actor.userId, type, id, body.reason, meta);
  }
}

@ApiTags('announcements')
@ApiBearerAuth()
@ModuleScope(ADMIN_MODULE_KEY)
@Controller()
export class AnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  @Get('announcements/current')
  async current() {
    return { items: await this.announcements.current() };
  }

  @RequirePermission(adminPermissions.announce)
  @Get('admin/announcements')
  async all() {
    return { items: await this.announcements.all() };
  }

  @RequirePermission(adminPermissions.announce)
  @Post('admin/announcements')
  create(
    @CurrentUser() actor: AuthUser,
    @Body() body: CreateAnnouncementDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.announcements.create(actor.userId, body, meta);
  }

  @RequirePermission(adminPermissions.announce)
  @Delete('admin/announcements/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.announcements.remove(actor.userId, id, meta);
  }
}

@ApiTags('support')
@ApiBearerAuth()
@ModuleScope(ADMIN_MODULE_KEY)
@Controller('support/tickets')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Get()
  async mine(@CurrentUser() user: AuthUser) {
    return { items: await this.support.mine(user.userId) };
  }

  @Post()
  open(@CurrentUser() user: AuthUser, @Body() body: OpenTicketDto) {
    return this.support.open(user.userId, body);
  }

  @Get(':id')
  detail(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.support.detail(id, { userId: user.userId });
  }

  @Post(':id/messages')
  reply(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: TicketMessageDto,
  ) {
    return this.support.memberReply(user.userId, id, body.body);
  }

  @Post(':id/close')
  @HttpCode(HttpStatus.OK)
  close(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.support.setStatus(id, 'CLOSED', { userId: user.userId });
  }
}

@ApiTags('admin: support')
@ApiBearerAuth()
@ModuleScope(ADMIN_MODULE_KEY)
@Controller('admin/support/tickets')
export class AdminSupportController {
  constructor(private readonly support: SupportService) {}

  @RequirePermission(adminPermissions.support)
  @Get()
  queue(@Query() query: TicketQueryDto) {
    return this.support.queue(query);
  }

  @RequirePermission(adminPermissions.support)
  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.support.detail(id);
  }

  @RequirePermission(adminPermissions.support)
  @Post(':id/messages')
  reply(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: TicketMessageDto,
  ) {
    return this.support.staffReply(actor.userId, id, body.body);
  }

  @RequirePermission(adminPermissions.support)
  @Post(':id/status')
  @HttpCode(HttpStatus.OK)
  status(@Param('id', ParseUUIDPipe) id: string, @Body() body: TicketStatusDto) {
    return this.support.setStatus(id, body.status);
  }
}

@ApiTags('admin: overview')
@ApiBearerAuth()
@ModuleScope(ADMIN_MODULE_KEY)
@Controller('admin/stats')
export class AdminStatsController {
  constructor(
    private readonly users: UsersService,
    private readonly reports: ReportsService,
    private readonly support: SupportService,
    private readonly moduleRef: ModuleRef,
  ) {}

  /** Network numbers come from the network module when it is installed. */
  private network(): NetworkRelations | null {
    try {
      return this.moduleRef.get<NetworkRelations>(NETWORK_RELATIONS, { strict: false });
    } catch {
      return null;
    }
  }

  @RequirePermission(adminPermissions.stats)
  @Get()
  async stats(): Promise<AdminStats> {
    const network = this.network();
    const [users, networkStats, openReports, openTickets] = await Promise.all([
      this.users.stats(),
      network ? network.platformStats() : null,
      this.reports.openCount(),
      this.support.openCount(),
    ]);
    return {
      users,
      network: networkStats,
      moderation: { openReports },
      support: { openTickets },
    };
  }
}
