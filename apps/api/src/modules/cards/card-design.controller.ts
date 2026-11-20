import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import {
  CARD_ORDER_KINDS,
  CARD_ORDER_STATUSES,
  CARD_TEMPLATE_STATUSES,
  VIDEO_MAX_BYTES,
  type CardOrderKind,
  type CardOrderStatus,
  type CardTemplateStatus,
} from '@rnp/shared';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import type { Response } from 'express';
import {
  CurrentUser,
  ImageUpload,
  ModuleScope,
  Public,
  RequirePermission,
  type AuthUser,
  type UploadedImageFile,
} from '../../core/index.js';
import { AdminThemesService } from './admin-themes.service.js';
import { CardDesignService } from './card-design.service.js';
import { CardOrdersService } from './card-orders.service.js';
import { CardReportsService } from './card-reports.service.js';
import { CARDS_MODULE_KEY, cardsPermissions } from './cards.manifest.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

class DesignDraftDto {
  @ApiProperty({ description: 'The whole theme JSON (validated by the theme schema)' })
  @IsObject()
  theme!: Record<string, unknown>;
}

class MyThemeCreateDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name!: string;

  @ApiProperty({ enum: ['draft', 'applied', 'theme', 'my-theme'] })
  @IsIn(['draft', 'applied', 'theme', 'my-theme'])
  from!: 'draft' | 'applied' | 'theme' | 'my-theme';

  @ApiPropertyOptional({ description: 'Theme key when from = theme' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  key?: string;

  @ApiPropertyOptional({ description: 'My Theme id when from = my-theme' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  id?: string;
}

class MyThemeRenameDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name!: string;
}

class OrderDto {
  @ApiProperty({ enum: CARD_ORDER_KINDS })
  @IsIn(CARD_ORDER_KINDS)
  kind!: CardOrderKind;

  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(500)
  quantity!: number;

  @ApiProperty()
  @IsObject()
  design!: Record<string, unknown>;

  @ApiProperty()
  @IsObject()
  shipping!: Record<string, unknown>;

  @ApiPropertyOptional({ description: 'Bulk orders: { type: company | chapter, name }' })
  @IsOptional()
  @IsObject()
  organization?: Record<string, unknown>;
}

class NfcUpdateDto {
  @ApiPropertyOptional({ description: 'Card address to open; null unassigns', nullable: true })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(40)
  username?: string | null;

  @ApiPropertyOptional({ enum: ['ACTIVE', 'DISABLED'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'DISABLED'])
  status?: 'ACTIVE' | 'DISABLED';
}

class AdminNfcUpdateDto extends NfcUpdateDto {
  @ApiPropertyOptional({ description: 'Chip serial number', nullable: true })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(64)
  chipUid?: string | null;
}

class ThemeCreateDto {
  @ApiProperty({ example: 'jewellery-gold' })
  @Transform(trim)
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'key must be lowercase words joined by hyphens',
  })
  @MaxLength(60)
  key!: string;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name!: string;

  @ApiPropertyOptional({ description: 'Copy this theme; blank starts from Classic' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  fromKey?: string;
}

class ThemeSaveDto {
  @ApiProperty()
  @IsObject()
  theme!: Record<string, unknown>;

  @ApiPropertyOptional({ description: 'Demo content shown in previews' })
  @IsOptional()
  @IsObject()
  demo?: Record<string, unknown>;
}

class ThemeStateDto {
  @ApiPropertyOptional({ enum: CARD_TEMPLATE_STATUSES })
  @IsOptional()
  @IsIn(CARD_TEMPLATE_STATUSES)
  status?: CardTemplateStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  featured?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  sortOrder?: number;
}

class ThemeImportDto {
  @ApiProperty({ description: 'A theme JSON, or { schemaVersion, theme, demo }' })
  @IsObject()
  file!: Record<string, unknown>;
}

class OrderStatusQueryDto {
  @ApiPropertyOptional({ enum: CARD_ORDER_STATUSES })
  @IsOptional()
  @IsIn(CARD_ORDER_STATUSES)
  status?: CardOrderStatus;
}

class AdminOrderUpdateDto {
  @ApiPropertyOptional({ enum: CARD_ORDER_STATUSES })
  @IsOptional()
  @IsIn(CARD_ORDER_STATUSES)
  status?: CardOrderStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  tracking?: string;

  @ApiPropertyOptional({ description: 'Shown to the member in the order history' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiPropertyOptional({ description: 'Only admins see this' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  adminNote?: string;
}

@ApiTags('card design')
@ApiBearerAuth()
@ModuleScope(CARDS_MODULE_KEY)
@Controller('cards/me')
export class CardDesignController {
  constructor(private readonly design: CardDesignService) {}

  @Get('design')
  get(@CurrentUser() user: AuthUser) {
    return this.design.design(user.userId);
  }

  @Put('design/draft')
  saveDraft(@CurrentUser() user: AuthUser, @Body() body: DesignDraftDto) {
    return this.design.saveDraft(user.userId, body.theme);
  }

  @Delete('design/draft')
  discardDraft(@CurrentUser() user: AuthUser) {
    return this.design.discardDraft(user.userId);
  }

  @Post('design/apply')
  @HttpCode(HttpStatus.OK)
  apply(@CurrentUser() user: AuthUser) {
    return this.design.apply(user.userId);
  }

  @Post('design/reset')
  @HttpCode(HttpStatus.OK)
  reset(@CurrentUser() user: AuthUser) {
    return this.design.reset(user.userId);
  }

  /** An image (up to 2 MB) or an MP4/WebM video (up to 20 MB) for the cover or background. */
  @Post('design/uploads')
  @ImageUpload(VIDEO_MAX_BYTES)
  upload(@CurrentUser() user: AuthUser, @UploadedFile() file: UploadedImageFile) {
    return this.design.upload(user.userId, file);
  }

  @Get('themes')
  async myThemes(@CurrentUser() user: AuthUser) {
    return { items: await this.design.myThemes(user.userId) };
  }

  @Post('themes')
  async saveMyTheme(@CurrentUser() user: AuthUser, @Body() body: MyThemeCreateDto) {
    return { items: await this.design.saveMyTheme(user.userId, body) };
  }

  @Patch('themes/:id')
  async renameMyTheme(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: MyThemeRenameDto,
  ) {
    return { items: await this.design.renameMyTheme(user.userId, id, body.name) };
  }

  @Delete('themes/:id')
  async deleteMyTheme(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return { items: await this.design.deleteMyTheme(user.userId, id) };
  }

  @Post('themes/:id/open')
  @HttpCode(HttpStatus.OK)
  openMyTheme(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.design.openMyTheme(user.userId, id);
  }
}

@ApiTags('card orders')
@ApiBearerAuth()
@ModuleScope(CARDS_MODULE_KEY)
@Controller('cards')
export class CardOrdersController {
  constructor(
    private readonly orders: CardOrdersService,
    private readonly reports: CardReportsService,
  ) {}

  @Get('order-options')
  options() {
    return this.orders.options();
  }

  @Get('orders')
  async mine(@CurrentUser() user: AuthUser) {
    return { items: await this.orders.mine(user.userId) };
  }

  @Post('orders')
  create(@CurrentUser() user: AuthUser, @Body() body: OrderDto) {
    return this.orders.create(user.userId, body);
  }

  /** Artwork for an order: an image (up to 2 MB) or a PDF (up to 10 MB). */
  @Post('orders/uploads')
  @ImageUpload(10 * 1024 * 1024)
  upload(@UploadedFile() file: UploadedImageFile) {
    return this.orders.uploadArtwork(file);
  }

  @Get('orders/:id')
  one(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.mineOne(user.userId, id);
  }

  @Post('orders/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.cancel(user.userId, id);
  }

  @Get('nfc')
  async nfc(@CurrentUser() user: AuthUser) {
    return { items: await this.orders.myNfcCards(user.userId) };
  }

  @Patch('nfc/:id')
  async updateNfc(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: NfcUpdateDto,
  ) {
    return { items: await this.orders.updateNfc(user.userId, id, body) };
  }

  @Get('me/stats/daily')
  daily(@CurrentUser() user: AuthUser) {
    return this.reports.daily(user.userId);
  }
}

@ApiTags('card orders')
@ModuleScope(CARDS_MODULE_KEY)
@Controller('public/nfc')
export class PublicNfcController {
  constructor(private readonly orders: CardOrdersService) {}

  /** The card an NFC chip opens (/t/<code> in the web app). Counts the tap. */
  @Public()
  @Get(':code')
  resolve(@Param('code') code: string) {
    return this.orders.resolveTap(code);
  }
}

@ApiTags('admin: card themes')
@ApiBearerAuth()
@ModuleScope(CARDS_MODULE_KEY)
@Controller('admin/card-themes')
export class AdminCardThemesController {
  constructor(private readonly themes: AdminThemesService) {}

  @Get()
  @RequirePermission(cardsPermissions.themes)
  async list() {
    return { items: await this.themes.list() };
  }

  @Post()
  @RequirePermission(cardsPermissions.themes)
  create(@CurrentUser() user: AuthUser, @Body() body: ThemeCreateDto) {
    return this.themes.create(user.userId, body);
  }

  @Post('import')
  @RequirePermission(cardsPermissions.themes)
  import(@CurrentUser() user: AuthUser, @Body() body: ThemeImportDto) {
    return this.themes.import(user.userId, body.file);
  }

  @Get(':key')
  @RequirePermission(cardsPermissions.themes)
  detail(@Param('key') key: string) {
    return this.themes.detail(key);
  }

  @Put(':key')
  @RequirePermission(cardsPermissions.themes)
  save(@CurrentUser() user: AuthUser, @Param('key') key: string, @Body() body: ThemeSaveDto) {
    return this.themes.save(user.userId, key, body);
  }

  @Patch(':key')
  @RequirePermission(cardsPermissions.themes)
  setState(@CurrentUser() user: AuthUser, @Param('key') key: string, @Body() body: ThemeStateDto) {
    return this.themes.setState(user.userId, key, body);
  }

  @Get(':key/export')
  @RequirePermission(cardsPermissions.themes)
  async export(@Param('key') key: string, @Res() res: Response): Promise<void> {
    const file = await this.themes.export(key);
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="${key}.theme.json"`);
    res.end(JSON.stringify(file, null, 2));
  }

  @Post(':key/versions/:versionId/restore')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(cardsPermissions.themes)
  restore(
    @CurrentUser() user: AuthUser,
    @Param('key') key: string,
    @Param('versionId', ParseUUIDPipe) versionId: string,
  ) {
    return this.themes.restore(user.userId, key, versionId);
  }
}

@ApiTags('admin: card orders')
@ApiBearerAuth()
@ModuleScope(CARDS_MODULE_KEY)
@Controller('admin')
export class AdminCardOrdersController {
  constructor(
    private readonly orders: CardOrdersService,
    private readonly reports: CardReportsService,
  ) {}

  @Get('card-orders')
  @RequirePermission(cardsPermissions.orders)
  async list(@Query() query: OrderStatusQueryDto) {
    return { items: await this.orders.adminList(query.status) };
  }

  @Get('card-orders/:id')
  @RequirePermission(cardsPermissions.orders)
  one(@Param('id', ParseUUIDPipe) id: string) {
    return this.orders.adminOne(id);
  }

  @Patch('card-orders/:id')
  @RequirePermission(cardsPermissions.orders)
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AdminOrderUpdateDto,
  ) {
    return this.orders.adminUpdate(user.userId, id, body);
  }

  @Patch('nfc-cards/:id')
  @RequirePermission(cardsPermissions.orders)
  updateNfc(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AdminNfcUpdateDto,
  ) {
    return this.orders.adminUpdateNfc(user.userId, id, body);
  }

  @Get('cards/report')
  @RequirePermission(cardsPermissions.reports)
  report() {
    return this.reports.adminReport();
  }
}
