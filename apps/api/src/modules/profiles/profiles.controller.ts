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
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import {
  LEVELS,
  LINK_VISIBILITIES,
  SOCIAL_PLATFORMS,
  type Level,
  type LinkVisibility,
  type SocialPlatform,
} from '@rnp/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  ApiError,
  CurrentUser,
  ModuleScope,
  PageQueryDto,
  Public,
  RateLimiter,
  ReqMeta,
  type AuthUser,
  type RequestMeta,
} from '../../core/index.js';
import { MemberConnectionsService } from './member-connections.service.js';
import { PROFILES_MODULE_KEY } from './profiles.manifest.js';
import { ProfilesService } from './profiles.service.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

class SocialLinkDto {
  @ApiProperty({ enum: SOCIAL_PLATFORMS })
  @IsIn(SOCIAL_PLATFORMS)
  platform!: SocialPlatform;

  @ApiProperty({ example: 'https://www.linkedin.com/in/asha-mehta' })
  @Transform(trim)
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxLength(500)
  url!: string;

  @ApiProperty({ enum: LINK_VISIBILITIES })
  @IsIn(LINK_VISIBILITIES)
  visibility!: LinkVisibility;
}

class SetSocialLinksDto {
  @ApiProperty({ type: [SocialLinkDto] })
  @IsArray()
  @ArrayMaxSize(SOCIAL_PLATFORMS.length)
  @ValidateNested({ each: true })
  @Type(() => SocialLinkDto)
  links!: SocialLinkDto[];
}

class DirectoryQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: 'Name or company' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  q?: string;

  @ApiPropertyOptional({ description: 'Business category from GET /v1/master/lookups' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  cityId?: string;

  @ApiPropertyOptional({ description: 'Verified members of this business group' })
  @IsOptional()
  @IsUUID()
  groupId?: string;

  @ApiPropertyOptional({ description: 'Verified members of this chapter (with groupId)' })
  @IsOptional()
  @IsUUID()
  chapterId?: string;

  @ApiPropertyOptional({ description: 'Members whose company is in this industry' })
  @IsOptional()
  @IsUUID()
  industryId?: string;

  @ApiPropertyOptional({ enum: LEVELS, description: 'At this level or above' })
  @IsOptional()
  @IsIn(LEVELS)
  level?: Level;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minPoints?: number;
}

class SuggestionsQueryDto {
  @ApiProperty({ description: 'Business category of the ask' })
  @IsUUID()
  categoryId!: string;

  @ApiPropertyOptional({ description: 'Members in this city come first' })
  @IsOptional()
  @IsUUID()
  cityId?: string;

  @ApiPropertyOptional({ default: 6, minimum: 1, maximum: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  limit?: number;
}

class ConnectRequestDto {
  @ApiPropertyOptional({ example: 'We met at the BNI Vadodara meeting last week.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  message?: string;
}

class BrowseQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: 'Name or company, 2 characters or more' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  q?: string;

  @ApiPropertyOptional({ description: 'Business category from GET /v1/master/lookups' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;
}

/** Browse searches allowed per IP address per minute. */
const BROWSE_LIMIT_PER_MINUTE = 60;

@ApiTags('profiles')
@ModuleScope(PROFILES_MODULE_KEY)
@Controller('public')
export class PublicBrowseController {
  constructor(
    private readonly profiles: ProfilesService,
    private readonly rateLimiter: RateLimiter,
  ) {}

  @Public()
  @Get('browse')
  async browse(@Query() query: BrowseQueryDto, @ReqMeta() meta: RequestMeta) {
    const check = await this.rateLimiter.consume(
      `browse:${meta.ip ?? 'unknown'}`,
      BROWSE_LIMIT_PER_MINUTE,
      60,
    );
    if (!check.allowed) {
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'RATE_LIMITED',
        'Too many searches. Try again shortly.',
        { retryAfterSeconds: check.retryAfterSeconds },
      );
    }
    return this.profiles.browse(query);
  }
}

@ApiTags('profiles')
@ApiBearerAuth()
@ModuleScope(PROFILES_MODULE_KEY)
@Controller()
export class ProfilesController {
  constructor(
    private readonly profiles: ProfilesService,
    private readonly memberConnections: MemberConnectionsService,
  ) {}

  @Get('profile/social-links')
  async links(@CurrentUser() user: AuthUser) {
    return { items: await this.profiles.links(user.userId) };
  }

  @Put('profile/social-links')
  async setLinks(@CurrentUser() user: AuthUser, @Body() body: SetSocialLinksDto) {
    return { items: await this.profiles.setLinks(user.userId, body.links) };
  }

  @Get('people')
  directory(@CurrentUser() user: AuthUser, @Query() query: DirectoryQueryDto) {
    return this.profiles.search(user.userId, query);
  }

  @Get('people/suggestions')
  async suggestions(@CurrentUser() user: AuthUser, @Query() query: SuggestionsQueryDto) {
    return {
      items: await this.profiles.suggestions(user.userId, {
        categoryId: query.categoryId,
        ...(query.cityId ? { cityId: query.cityId } : {}),
        limit: query.limit ?? 6,
      }),
    };
  }

  @Get('people/:id')
  person(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.profiles.person(user.userId, id);
  }

  @Post('people/:id/connect')
  connect(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ConnectRequestDto,
  ) {
    return this.memberConnections.request(user.userId, id, body.message || null);
  }

  @Get('member-connections')
  async memberConnectionList(@CurrentUser() user: AuthUser) {
    return { items: await this.memberConnections.list(user.userId) };
  }

  @Post('member-connections/:id/accept')
  @HttpCode(HttpStatus.OK)
  accept(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.memberConnections.respond(user.userId, id, 'ACCEPTED');
  }

  @Post('member-connections/:id/decline')
  @HttpCode(HttpStatus.OK)
  decline(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.memberConnections.respond(user.userId, id, 'DECLINED');
  }

  @Delete('member-connections/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeMemberConnection(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.memberConnections.remove(user.userId, id);
  }
}
