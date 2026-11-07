import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  CurrentUser,
  ModuleScope,
  PageQueryDto,
  Public,
  ReqMeta,
  RequirePermission,
  type AuthUser,
  type RequestMeta,
} from '../../core/index.js';
import { PointsHandlers } from './points.handlers.js';
import { POINTS_MODULE_KEY, pointsPermissions } from './points.manifest.js';
import { PointsService } from './points.service.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

class LeaderboardQueryDto {
  @ApiPropertyOptional({ enum: ['all', 'month'], default: 'all' })
  @IsOptional()
  @IsIn(['all', 'month'])
  period?: 'all' | 'month';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  cityId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  groupId?: string;
}

class EntriesQueryDto extends PageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  userId?: string;
}

class AdjustPointsDto {
  @ApiProperty()
  @IsUUID()
  userId!: string;

  @ApiProperty({
    enum: ['ADMIN_ADJUSTMENT', 'SPAM_REPORT_UPHELD'],
    description: 'SPAM_REPORT_UPHELD applies the configured penalty; points are then ignored',
  })
  @IsIn(['ADMIN_ADJUSTMENT', 'SPAM_REPORT_UPHELD'])
  rule!: 'ADMIN_ADJUSTMENT' | 'SPAM_REPORT_UPHELD';

  @ApiPropertyOptional({ example: -20, description: 'Positive adds, negative removes' })
  @ValidateIf((o: AdjustPointsDto) => o.rule === 'ADMIN_ADJUSTMENT')
  @Type(() => Number)
  @IsInt()
  @Min(-10_000)
  @Max(10_000)
  points?: number;

  @ApiProperty({ example: 'Duplicate introductions between the same two members' })
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  note!: string;
}

class ReverseDto {
  @ApiProperty({ example: 'Introduction was not real' })
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  note!: string;
}

@ApiTags('points')
@ApiBearerAuth()
@ModuleScope(POINTS_MODULE_KEY)
@Controller('points')
export class PointsController {
  constructor(private readonly points: PointsService) {}

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.points.mine(user.userId);
  }

  @Get('history')
  history(@CurrentUser() user: AuthUser, @Query() query: PageQueryDto) {
    return this.points.history(user.userId, query);
  }
}

@ApiTags('points')
@ModuleScope(POINTS_MODULE_KEY)
@Controller('public')
export class PublicLeaderboardController {
  constructor(private readonly points: PointsService) {}

  @Public()
  @Get('leaderboard')
  async top(@Query() query: LeaderboardQueryDto) {
    return { items: await this.points.leaderboard(query) };
  }
}

@ApiTags('admin: points')
@ApiBearerAuth()
@ModuleScope(POINTS_MODULE_KEY)
@Controller('admin/points')
export class AdminPointsController {
  constructor(
    private readonly points: PointsService,
    private readonly handlers: PointsHandlers,
  ) {}

  @RequirePermission(pointsPermissions.manage)
  @Get('entries')
  entries(@Query() query: EntriesQueryDto) {
    return this.points.entries(query);
  }

  @RequirePermission(pointsPermissions.manage)
  @Post('adjust')
  adjust(
    @Body() body: AdjustPointsDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.points.adjust(body, actor.userId, meta);
  }

  @RequirePermission(pointsPermissions.manage)
  @Post('entries/:id/reverse')
  @HttpCode(HttpStatus.OK)
  reverse(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReverseDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.points.reverse(id, body.note, actor.userId, meta);
  }

  @RequirePermission(pointsPermissions.manage)
  @Post('rebuild')
  @HttpCode(HttpStatus.OK)
  async rebuild() {
    return { added: await this.handlers.rebuild() };
  }
}
