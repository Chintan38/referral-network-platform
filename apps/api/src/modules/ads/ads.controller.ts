import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type { Response } from 'express';
import {
  ApiError,
  CurrentUser,
  ImageUpload,
  ModuleScope,
  Public,
  ReqMeta,
  RequirePermission,
  type AuthenticatedRequest,
  type AuthUser,
  type RequestMeta,
  type UploadedImageFile,
} from '../../core/index.js';
import { AdsAdminService } from './ads-admin.service.js';
import { AdsServingService } from './ads-serving.service.js';
import { ADS_MODULE_KEY, adsPermissions as P } from './ads.manifest.js';

class ServeQueryDto {
  @ApiProperty({ example: 'dashboard' })
  @IsString()
  @MaxLength(40)
  placement!: string;
}

class ClickQueryDto {
  @ApiProperty()
  @IsString()
  @MaxLength(40)
  p!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(64)
  t!: string;
}

class RangeQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;
}

class PlacementDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(5)
  maxAds?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

@ApiTags('ads')
@ModuleScope(ADS_MODULE_KEY)
@Controller('public/ads')
export class PublicAdsController {
  constructor(private readonly serving: AdsServingService) {}

  /** Signed-in members (bearer token) get ads targeted to them; guests get untargeted ads. */
  @Public()
  @Get()
  async serve(
    @Query() query: ServeQueryDto,
    @Req() req: AuthenticatedRequest,
    @ReqMeta() meta: RequestMeta,
  ) {
    const viewer = this.serving.viewer(req.auth?.userId ?? null, meta);
    return { items: await this.serving.serve(query.placement, viewer) };
  }

  @Public()
  @Get(':id/click')
  async click(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ClickQueryDto,
    @Req() req: AuthenticatedRequest,
    @ReqMeta() meta: RequestMeta,
    @Res() res: Response,
  ): Promise<void> {
    const target = await this.serving.click(
      id,
      query.p,
      query.t,
      this.serving.viewer(req.auth?.userId ?? null, meta),
    );
    if (!target) throw new ApiError(HttpStatus.NOT_FOUND, 'AD_NOT_FOUND', 'Ad not found');
    res.setHeader('cache-control', 'no-store');
    res.redirect(HttpStatus.FOUND, target);
  }
}

@ApiTags('admin: ads')
@ApiBearerAuth()
@ModuleScope(ADS_MODULE_KEY)
@Controller('admin')
export class AdminAdsController {
  constructor(private readonly admin: AdsAdminService) {}

  @Get('ads')
  @RequirePermission(P.manage)
  async ads() {
    return { items: await this.admin.ads() };
  }

  /** Body: the ad (see AdInput in @rnp/shared). */
  @Post('ads')
  @RequirePermission(P.manage)
  async createAd(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return { items: await this.admin.saveAd(user.userId, null, body) };
  }

  @Patch('ads/:id')
  @RequirePermission(P.manage)
  async updateAd(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return { items: await this.admin.saveAd(user.userId, id, body) };
  }

  @Post('ads/uploads')
  @RequirePermission(P.manage)
  @ImageUpload()
  upload(@UploadedFile() file: UploadedImageFile) {
    return this.admin.upload(file);
  }

  @Get('ads/report')
  @RequirePermission(P.manage)
  report(@Query() query: RangeQueryDto) {
    return this.admin.report(query.from, query.to);
  }

  @Get('ad-advertisers')
  @RequirePermission(P.manage)
  async advertisers() {
    return { items: await this.admin.advertisers() };
  }

  @Post('ad-advertisers')
  @RequirePermission(P.manage)
  async createAdvertiser(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return { items: await this.admin.saveAdvertiser(user.userId, null, body) };
  }

  @Patch('ad-advertisers/:id')
  @RequirePermission(P.manage)
  async updateAdvertiser(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return { items: await this.admin.saveAdvertiser(user.userId, id, body) };
  }

  @Get('ad-placements')
  @RequirePermission(P.manage)
  async placements() {
    return { items: await this.admin.placements() };
  }

  @Patch('ad-placements/:id')
  @RequirePermission(P.manage)
  async updatePlacement(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: PlacementDto,
  ) {
    return { items: await this.admin.updatePlacement(user.userId, id, body) };
  }
}
