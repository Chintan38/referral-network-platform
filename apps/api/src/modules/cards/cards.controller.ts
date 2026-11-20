import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import {
  APPOINTMENT_STATUSES,
  CARD_EVENTS,
  CARD_SOURCES,
  CARD_STATUSES,
  DOCUMENT_MAX_BYTES,
  LEAD_STATUSES,
  type AppointmentStatus,
  type CardContentInput,
  type CardEventType,
  type CardSource,
  type CardStatus,
  type LeadStatus,
} from '@rnp/shared';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import type { Response } from 'express';
import {
  CurrentUser,
  ImageUpload,
  ModuleScope,
  Public,
  ReqMeta,
  type AuthUser,
  type RequestMeta,
  type UploadedImageFile,
} from '../../core/index.js';
import { CardInteractionsService } from './card-interactions.service.js';
import { CARDS_MODULE_KEY } from './cards.manifest.js';
import { CardsService } from './cards.service.js';
import { ThemesService } from './themes.service.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const blankToUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || undefined : value;
const USERNAME = /^[a-z0-9-]{3,30}$/;

class CreateCardDto {
  @ApiProperty({ example: 'asha-mehta', description: 'The card address: /u/<username>' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @Matches(USERNAME, { message: 'username must be 3 to 30 lowercase letters, digits or hyphens' })
  username!: string;

  @ApiPropertyOptional({ example: 'classic' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  templateKey?: string;
}

class UpdateCardDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @Matches(USERNAME, { message: 'username must be 3 to 30 lowercase letters, digits or hyphens' })
  username?: string;

  @ApiPropertyOptional({ description: 'Switch theme; content is kept' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  templateKey?: string;

  @ApiPropertyOptional({ enum: CARD_STATUSES })
  @IsOptional()
  @IsIn(CARD_STATUSES)
  status?: CardStatus;

  @ApiPropertyOptional({ description: 'The whole card content (validated by the content schema)' })
  @IsOptional()
  @IsObject()
  content?: CardContentInput;
}

class UsernameQueryDto {
  @ApiProperty()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsString()
  @MaxLength(40)
  username!: string;
}

class CardEventDto {
  @ApiProperty({ enum: CARD_EVENTS })
  @IsIn(CARD_EVENTS)
  type!: CardEventType;

  @ApiPropertyOptional({ enum: CARD_SOURCES })
  @IsOptional()
  @IsIn(CARD_SOURCES)
  source?: CardSource;
}

class LeadDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(blankToUndefined)
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(blankToUndefined)
  @Matches(/^\+?[0-9][0-9 ()-]{6,19}$/, { message: 'phone must be a phone number' })
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  message?: string;

  @ApiPropertyOptional({ description: 'Leave empty (spam trap)' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  website?: string;
}

class SlotsQueryDto {
  @ApiProperty({ example: '2026-12-01' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date!: string;
}

class BookingDto extends LeadDto {
  @ApiProperty({ example: '2026-12-01' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date!: string;

  @ApiProperty({ example: '10:30' })
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  time!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

class LeadStatusDto {
  @ApiProperty({ enum: LEAD_STATUSES })
  @IsIn(LEAD_STATUSES)
  status!: LeadStatus;
}

class AppointmentStatusDto {
  @ApiProperty({ enum: APPOINTMENT_STATUSES })
  @IsIn(APPOINTMENT_STATUSES)
  status!: AppointmentStatus;
}

@ApiTags('card themes')
@ModuleScope(CARDS_MODULE_KEY)
@Controller('public/card-themes')
export class PublicCardThemesController {
  constructor(private readonly themes: ThemesService) {}

  @Public()
  @Get()
  async list() {
    return { items: await this.themes.list() };
  }

  @Public()
  @Get(':key/preview.svg')
  @Header('content-type', 'image/svg+xml')
  @Header('cache-control', 'public, max-age=3600')
  preview(@Param('key') key: string) {
    return this.themes.previewSvg(key);
  }

  @Public()
  @Get(':key/demo-card')
  demoCard(@Param('key') key: string) {
    return this.themes.demoCard(key);
  }

  @Public()
  @Get(':key/demo/:asset')
  @Header('content-type', 'image/svg+xml')
  @Header('cache-control', 'public, max-age=3600')
  demoAsset(@Param('key') key: string, @Param('asset') asset: string) {
    return this.themes.demoAsset(key, asset.replace(/\.svg$/, ''));
  }

  @Public()
  @Get(':key')
  detail(@Param('key') key: string) {
    return this.themes.detail(key);
  }
}

@ApiTags('cards')
@ModuleScope(CARDS_MODULE_KEY)
@Controller('public/cards')
export class PublicCardsController {
  constructor(
    private readonly cards: CardsService,
    private readonly interactions: CardInteractionsService,
  ) {}

  @Public()
  @Get(':username')
  card(@Param('username') username: string) {
    return this.cards.byUsername(username);
  }

  @Public()
  @Get(':username/vcard')
  async vcard(@Param('username') username: string, @Res() res: Response): Promise<void> {
    const vcard = await this.cards.vcard(username);
    res.setHeader('content-type', 'text/vcard; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="${username}.vcf"`);
    res.end(vcard);
  }

  @Public()
  @Post(':username/events')
  @HttpCode(HttpStatus.ACCEPTED)
  event(
    @Param('username') username: string,
    @Body() body: CardEventDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.interactions.record(username, body, meta);
  }

  @Public()
  @Post(':username/leads')
  lead(@Param('username') username: string, @Body() body: LeadDto, @ReqMeta() meta: RequestMeta) {
    return this.interactions.createLead(username, body, meta);
  }

  @Public()
  @Get(':username/slots')
  slots(@Param('username') username: string, @Query() query: SlotsQueryDto) {
    return this.interactions.slots(username, query.date);
  }

  @Public()
  @Post(':username/appointments')
  book(
    @Param('username') username: string,
    @Body() body: BookingDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.interactions.book(username, body, meta);
  }
}

@ApiTags('cards')
@ApiBearerAuth()
@ModuleScope(CARDS_MODULE_KEY)
@Controller('cards')
export class CardsController {
  constructor(
    private readonly cards: CardsService,
    private readonly interactions: CardInteractionsService,
  ) {}

  @Get('me')
  async mine(@CurrentUser() user: AuthUser) {
    return { card: await this.cards.mine(user.userId) };
  }

  @Post('me')
  create(@CurrentUser() user: AuthUser, @Body() body: CreateCardDto) {
    return this.cards.create(user.userId, body);
  }

  @Patch('me')
  update(@CurrentUser() user: AuthUser, @Body() body: UpdateCardDto) {
    return this.cards.update(user.userId, body);
  }

  /** ?design=draft shows the unpublished design from the theme editor. */
  @Get('me/preview')
  preview(@CurrentUser() user: AuthUser, @Query('design') design?: string) {
    return this.cards.preview(user.userId, design === 'draft');
  }

  /** An image (JPEG, PNG, WebP up to 2 MB) or a PDF catalogue (up to 10 MB). */
  @Post('me/uploads')
  @ImageUpload(DOCUMENT_MAX_BYTES)
  upload(@CurrentUser() user: AuthUser, @UploadedFile() file: UploadedImageFile) {
    return this.cards.upload(user.userId, file);
  }

  @Get('username-available')
  available(@Query() query: UsernameQueryDto) {
    return this.cards.usernameAvailable(query.username);
  }

  @Get('me/leads')
  async leads(@CurrentUser() user: AuthUser) {
    return { items: await this.interactions.leads(user.userId) };
  }

  @Patch('me/leads/:id')
  async leadStatus(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: LeadStatusDto,
  ) {
    return { items: await this.interactions.setLeadStatus(user.userId, id, body.status) };
  }

  @Get('me/appointments')
  async appointments(@CurrentUser() user: AuthUser) {
    return { items: await this.interactions.appointments(user.userId) };
  }

  @Patch('me/appointments/:id')
  async appointmentStatus(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AppointmentStatusDto,
  ) {
    return { items: await this.interactions.setAppointmentStatus(user.userId, id, body.status) };
  }

  @Get('me/stats')
  stats(@CurrentUser() user: AuthUser) {
    return this.interactions.stats(user.userId);
  }
}
