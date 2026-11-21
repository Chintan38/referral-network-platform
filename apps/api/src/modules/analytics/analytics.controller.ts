import { Body, Controller, Get, Put, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { GOAL_METRICS, type GoalMetric } from '@rnp/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import type { Response } from 'express';
import { CurrentUser, ModuleScope, RequirePermission, type AuthUser } from '../../core/index.js';
import { AnalyticsAdminService } from './analytics-admin.service.js';
import { AnalyticsDashboardService, parseRange } from './analytics-dashboard.service.js';
import { AnalyticsPreferencesService } from './analytics-preferences.service.js';
import { ANALYTICS_MODULE_KEY, analyticsPermissions } from './analytics.manifest.js';

class RangeQueryDto {
  @ApiPropertyOptional({ example: '2026-11-01', description: 'First day (India time)' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30', description: 'Last day, included' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;

  @ApiPropertyOptional({ description: 'Compare with the same-length period before' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  compare?: boolean;
}

class GoalDto {
  @ApiProperty({ enum: GOAL_METRICS })
  @IsIn(GOAL_METRICS)
  metric!: GoalMetric;

  @ApiProperty({ description: 'Target for a calendar month' })
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  target!: number;
}

class PreferencesDto {
  @ApiProperty({ description: 'A summary email every Monday morning' })
  @IsBoolean()
  weeklyReport!: boolean;

  @ApiProperty({ type: [GoalDto] })
  @IsArray()
  @ArrayMaxSize(GOAL_METRICS.length)
  @ValidateNested({ each: true })
  @Type(() => GoalDto)
  goals!: GoalDto[];
}

@ApiTags('analytics')
@ApiBearerAuth()
@ModuleScope(ANALYTICS_MODULE_KEY)
@Controller('analytics/me')
export class AnalyticsController {
  constructor(
    private readonly dashboard: AnalyticsDashboardService,
    private readonly preferences: AnalyticsPreferencesService,
  ) {}

  @Get('dashboard')
  get(@CurrentUser() user: AuthUser, @Query() query: RangeQueryDto) {
    return this.dashboard.dashboard(
      user.userId,
      parseRange(query.from, query.to),
      query.compare ?? false,
    );
  }

  @Get('export')
  async export(
    @CurrentUser() user: AuthUser,
    @Query() query: RangeQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const range = parseRange(query.from, query.to);
    const csv = await this.dashboard.csv(user.userId, range);
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader(
      'content-disposition',
      `attachment; filename="dashboard-${range.from}-to-${range.to}.csv"`,
    );
    res.end(csv);
  }

  @Get('preferences')
  getPreferences(@CurrentUser() user: AuthUser) {
    return this.preferences.get(user.userId);
  }

  @Put('preferences')
  setPreferences(@CurrentUser() user: AuthUser, @Body() body: PreferencesDto) {
    return this.preferences.set(user.userId, body);
  }
}

class AdminRangeQueryDto {
  @ApiPropertyOptional({ example: '2026-11-01' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;
}

class GroupQueryDto extends AdminRangeQueryDto {
  @ApiProperty()
  @IsUUID()
  groupId!: string;

  @ApiPropertyOptional({ description: 'Master city id' })
  @IsOptional()
  @IsUUID()
  cityId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  chapterId?: string;
}

class ExportQueryDto extends AdminRangeQueryDto {
  @ApiProperty({ enum: ['overview', 'groups'] })
  @IsIn(['overview', 'groups'])
  report!: 'overview' | 'groups';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  groupId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  cityId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  chapterId?: string;
}

@ApiTags('admin: analytics')
@ApiBearerAuth()
@ModuleScope(ANALYTICS_MODULE_KEY)
@Controller('admin/analytics')
export class AdminAnalyticsController {
  constructor(private readonly admin: AnalyticsAdminService) {}

  @Get('overview')
  @RequirePermission(analyticsPermissions.platform)
  overview(@Query() query: AdminRangeQueryDto) {
    return this.admin.overview(parseRange(query.from, query.to));
  }

  @Get('groups')
  @RequirePermission(analyticsPermissions.platform)
  groups(@Query() query: GroupQueryDto) {
    return this.admin.group(parseRange(query.from, query.to), query);
  }

  @Get('export')
  @RequirePermission(analyticsPermissions.export)
  async export(@Query() query: ExportQueryDto, @Res() res: Response): Promise<void> {
    const range = parseRange(query.from, query.to);
    const csv = await this.admin.csv(query.report, range, query);
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader(
      'content-disposition',
      `attachment; filename="${query.report}-${range.from}-to-${range.to}.csv"`,
    );
    res.end(csv);
  }
}
