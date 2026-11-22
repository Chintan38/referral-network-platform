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
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  CurrentUser,
  ModuleScope,
  Public,
  ReqMeta,
  type AuthUser,
  type RequestMeta,
} from '../../core/index.js';
import { AsksService } from './asks.service.js';
import { BrowseService } from './browse.service.js';
import { ConnectionsService } from './connections.service.js';
import {
  AskListQueryDto,
  BrowseRequestDto,
  ClaimMagicAskDto,
  ConnectionListQueryDto,
  CreateAskDto,
  CreateConnectionDto,
  DeclineMatchDto,
  MagicAskDto,
  MatchListQueryDto,
  MessagesQueryDto,
  OutcomeDto,
  PublicAskSearchDto,
  SendMessageDto,
  UpdateConnectionDto,
} from './dto.js';
import { IntroductionsService } from './introductions.service.js';
import { MagicAskService } from './magic-ask.service.js';
import { NETWORK_MODULE_KEY } from './network.manifest.js';

@ApiTags('network')
@ApiBearerAuth()
@ModuleScope(NETWORK_MODULE_KEY)
@Controller('network')
export class NetworkSummaryController {
  constructor(private readonly asks: AsksService) {}

  @Get('summary')
  summary(@CurrentUser() user: AuthUser) {
    return this.asks.summary(user.userId);
  }
}

@ApiTags('network: browse')
@ApiBearerAuth()
@ModuleScope(NETWORK_MODULE_KEY)
@Controller('browse')
export class BrowseController {
  constructor(private readonly browse: BrowseService) {}

  @Get('contacts/:id')
  contact(@Param('id', ParseUUIDPipe) id: string) {
    return this.browse.contact(id);
  }

  @Post('contacts/:id/request')
  request(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: BrowseRequestDto,
  ) {
    return this.browse.requestIntroduction(user.userId, id, body.purpose);
  }
}

@ApiTags('network: connections')
@ApiBearerAuth()
@ModuleScope(NETWORK_MODULE_KEY)
@Controller('connections')
export class ConnectionsController {
  constructor(private readonly connections: ConnectionsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ConnectionListQueryDto) {
    return this.connections.list(user.userId, query);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: CreateConnectionDto) {
    return this.connections.create(user.userId, body);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.connections.get(user.userId, id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateConnectionDto,
  ) {
    return this.connections.update(user.userId, id, body);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.connections.remove(user.userId, id);
  }
}

@ApiTags('network: asks')
@ApiBearerAuth()
@ModuleScope(NETWORK_MODULE_KEY)
@Controller('asks')
export class AsksController {
  constructor(private readonly asks: AsksService) {}

  @Get()
  async list(@CurrentUser() user: AuthUser, @Query() query: AskListQueryDto) {
    return { items: await this.asks.listMine(user.userId, query.status) };
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: CreateAskDto) {
    return this.asks.create(user.userId, body);
  }

  @Get(':id')
  detail(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.asks.detail(user.userId, id);
  }

  @Post(':id/close')
  @HttpCode(HttpStatus.OK)
  close(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.asks.close(user.userId, id);
  }

  /** Uses one boost credit. */
  @Post(':id/boost')
  @HttpCode(HttpStatus.OK)
  boost(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.asks.boost(user.userId, id);
  }
}

@ApiTags('network: requests')
@ApiBearerAuth()
@ModuleScope(NETWORK_MODULE_KEY)
@Controller('matches')
export class MatchesController {
  constructor(private readonly introductions: IntroductionsService) {}

  @Get('incoming')
  async incoming(@CurrentUser() user: AuthUser, @Query() query: MatchListQueryDto) {
    return { items: await this.introductions.incoming(user.userId, query.status) };
  }

  @Post(':id/accept')
  @HttpCode(HttpStatus.OK)
  accept(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.introductions.accept(user.userId, id);
  }

  @Post(':id/decline')
  @HttpCode(HttpStatus.NO_CONTENT)
  async decline(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: DeclineMatchDto,
  ) {
    await this.introductions.decline(user.userId, id, body.reason ?? null);
  }
}

@ApiTags('network: introductions and chat')
@ApiBearerAuth()
@ModuleScope(NETWORK_MODULE_KEY)
@Controller('introductions')
export class IntroductionsController {
  constructor(private readonly introductions: IntroductionsService) {}

  @Get()
  async list(@CurrentUser() user: AuthUser) {
    return { items: await this.introductions.list(user.userId) };
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.introductions.get(user.userId, id);
  }

  @Get(':id/messages')
  async messages(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: MessagesQueryDto,
  ) {
    return { items: await this.introductions.messages(user.userId, id, query.after) };
  }

  @Post(':id/messages')
  send(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SendMessageDto,
  ) {
    return this.introductions.send(user.userId, id, body.body);
  }

  @Post(':id/read')
  @HttpCode(HttpStatus.OK)
  read(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.introductions.markRead(user.userId, id);
  }

  @Post(':id/outcome')
  @HttpCode(HttpStatus.OK)
  outcome(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: OutcomeDto,
  ) {
    return this.introductions.recordOutcome(user.userId, id, body);
  }
}

/** Endpoints for guests. A token, when sent, is still read (signed-in members see more). */
@ApiTags('network: public')
@ModuleScope(NETWORK_MODULE_KEY)
@Controller('public')
export class PublicNetworkController {
  constructor(
    private readonly asks: AsksService,
    private readonly magicAsk: MagicAskService,
  ) {}

  @Public()
  @Get('asks')
  search(@CurrentUser() user: AuthUser | undefined, @Query() query: PublicAskSearchDto) {
    return this.asks.publicSearch(user?.userId ?? null, query);
  }

  @Public()
  @Post('magic-ask')
  @HttpCode(HttpStatus.OK)
  magic(
    @CurrentUser() user: AuthUser | undefined,
    @Body() body: MagicAskDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.magicAsk.search(body, user?.userId ?? null, meta.ip ?? null);
  }
}

@ApiTags('network: public')
@ApiBearerAuth()
@ModuleScope(NETWORK_MODULE_KEY)
@Controller('magic-ask')
export class MagicAskController {
  constructor(private readonly magicAsk: MagicAskService) {}

  @Post('claim')
  @HttpCode(HttpStatus.OK)
  claim(@CurrentUser() user: AuthUser, @Body() body: ClaimMagicAskDto) {
    return this.magicAsk.claim(user.userId, body.token, body.purpose);
  }
}
