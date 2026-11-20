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
  UploadedFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  ApiError,
  CurrentUser,
  FilesService,
  ImageUpload,
  ModuleScope,
  Public,
  RateLimiter,
  ReqMeta,
  RequirePermission,
  type AuthUser,
  type RequestMeta,
  type UploadedImageFile,
} from '../../core/index.js';
import {
  AddAliasDto,
  AddMyCompanyDto,
  CompanyAdminQueryDto,
  CompanySearchQueryDto,
  CreateCategoryDto,
  CreateChapterDto,
  CreateCompanyDto,
  CreateGroupDto,
  LookupInputDto,
  LookupKindParam,
  LookupRenameDto,
  MergeCompanyDto,
  MembershipReviewQueryDto,
  RequestMembershipDto,
  ReviewMembershipDto,
  SetCategoriesDto,
  SuggestCompanyDto,
  UpdateCompanyDto,
  UpdateMyCompanyDto,
} from './dto.js';
import { CompanyAdminService } from './company-admin.service.js';
import { MASTERDATA_MODULE_KEY, masterDataPermissions } from './masterdata.manifest.js';
import { MasterDataReaderService } from './masterdata.reader.js';
import { MasterDataService } from './masterdata.service.js';
import { MyMasterDataService } from './my-masterdata.service.js';

/** Company searches allowed per IP address per minute (the Magic Ask box autocompletes). */
const SEARCH_LIMIT_PER_MINUTE = 120;
/** Companies a member may add per hour. */
const SUGGEST_LIMIT_PER_HOUR = 30;

/**
 * Master lists for pickers and autocomplete. Public: guests use them in the Magic Ask box.
 * Master data holds no personal data.
 */
@ApiTags('master data')
@ModuleScope(MASTERDATA_MODULE_KEY)
@Controller('master')
export class MasterDataController {
  constructor(
    private readonly masterData: MasterDataService,
    private readonly reader: MasterDataReaderService,
    private readonly rateLimiter: RateLimiter,
  ) {}

  @Public()
  @Get('lookups')
  lookups() {
    return this.reader.lookups();
  }

  @Public()
  @Get('companies')
  async companies(@Query() query: CompanySearchQueryDto, @ReqMeta() meta: RequestMeta) {
    const check = await this.rateLimiter.consume(
      `company-search:${meta.ip ?? 'unknown'}`,
      SEARCH_LIMIT_PER_MINUTE,
      60,
    );
    if (!check.allowed) {
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'RATE_LIMITED',
        'Too many searches. Try again shortly.',
        {
          retryAfterSeconds: check.retryAfterSeconds,
        },
      );
    }
    return { items: await this.masterData.searchCompanies(query.q, query.limit) };
  }

  @Public()
  @Get('groups')
  async groups() {
    return { items: await this.masterData.groups() };
  }

  @ApiBearerAuth()
  @Post('companies')
  async addCompany(
    @CurrentUser() user: AuthUser,
    @Body() body: SuggestCompanyDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    const check = await this.rateLimiter.consume(
      `company-suggest:${user.userId}`,
      SUGGEST_LIMIT_PER_HOUR,
      3600,
    );
    if (!check.allowed) {
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'RATE_LIMITED',
        'Too many new companies. Try again later.',
        {
          retryAfterSeconds: check.retryAfterSeconds,
        },
      );
    }
    return this.masterData.findOrCreateByName(body.name, user.userId, meta);
  }
}

/** The signed-in user's companies and group memberships. */
@ApiTags('me: companies and groups')
@ApiBearerAuth()
@ModuleScope(MASTERDATA_MODULE_KEY)
@Controller('me')
export class MyMasterDataController {
  constructor(
    private readonly mine: MyMasterDataService,
    private readonly files: FilesService,
  ) {}

  @Get('companies')
  async companies(@CurrentUser() user: AuthUser) {
    return { items: await this.mine.companies(user.userId) };
  }

  @Post('companies')
  async addCompany(
    @CurrentUser() user: AuthUser,
    @Body() body: AddMyCompanyDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return { items: await this.mine.addCompany(user.userId, body, meta) };
  }

  @Patch('companies/:id')
  async updateCompany(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateMyCompanyDto,
  ) {
    return { items: await this.mine.updateCompany(user.userId, id, body) };
  }

  @Delete('companies/:id')
  async removeCompany(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return { items: await this.mine.removeCompany(user.userId, id) };
  }

  /** Logo of one of my companies: JPEG, PNG or WebP up to 2 MB, multipart field "file". */
  @Put('companies/:id/logo')
  @ImageUpload()
  async uploadCompanyLogo(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: UploadedImageFile,
  ) {
    const fileId = await this.files.saveImage(file);
    return { items: await this.mine.setCompanyLogo(user.userId, id, fileId) };
  }

  @Delete('companies/:id/logo')
  async removeCompanyLogo(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return { items: await this.mine.setCompanyLogo(user.userId, id, null) };
  }

  @Get('categories')
  async categories(@CurrentUser() user: AuthUser) {
    return { items: await this.mine.categories(user.userId) };
  }

  @Put('categories')
  async setCategories(@CurrentUser() user: AuthUser, @Body() body: SetCategoriesDto) {
    return { items: await this.mine.setCategories(user.userId, body.categoryIds) };
  }

  @Get('memberships')
  async memberships(@CurrentUser() user: AuthUser) {
    return { items: await this.mine.memberships(user.userId) };
  }

  @Post('memberships')
  async requestMembership(@CurrentUser() user: AuthUser, @Body() body: RequestMembershipDto) {
    return { items: await this.mine.requestMembership(user.userId, body) };
  }

  @Delete('memberships/:id')
  async removeMembership(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return { items: await this.mine.removeMembership(user.userId, id) };
  }
}

@ApiTags('admin: master data')
@ApiBearerAuth()
@ModuleScope(MASTERDATA_MODULE_KEY)
@Controller('admin/master')
export class AdminMasterDataController {
  constructor(
    private readonly masterData: MasterDataService,
    private readonly mine: MyMasterDataService,
    private readonly reader: MasterDataReaderService,
    private readonly files: FilesService,
    private readonly companies: CompanyAdminService,
  ) {}

  @RequirePermission(masterDataPermissions.manage)
  @Get('companies')
  listCompanies(@Query() query: CompanyAdminQueryDto) {
    return this.companies.list(query);
  }

  @RequirePermission(masterDataPermissions.manage)
  @Get('companies/:id')
  company(@Param('id', ParseUUIDPipe) id: string) {
    return this.companies.get(id);
  }

  @RequirePermission(masterDataPermissions.manage)
  @Patch('companies/:id')
  updateCompany(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateCompanyDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.companies.update(id, body, actor.userId, meta);
  }

  @RequirePermission(masterDataPermissions.manage)
  @Delete('companies/:id/aliases/:aliasId')
  removeAlias(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('aliasId', ParseUUIDPipe) aliasId: string,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.companies.removeAlias(id, aliasId, actor.userId, meta);
  }

  /** Merges this company (the duplicate) into another one. */
  @RequirePermission(masterDataPermissions.manage)
  @Post('companies/:id/merge')
  @HttpCode(HttpStatus.OK)
  merge(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: MergeCompanyDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.companies.merge(id, body.intoId, actor.userId, meta);
  }

  @RequirePermission(masterDataPermissions.manage)
  @Post('lookups/:kind')
  createLookup(
    @Param() params: LookupKindParam,
    @Body() body: LookupInputDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.companies.createLookup(params.kind, body, actor.userId, meta);
  }

  @RequirePermission(masterDataPermissions.manage)
  @Patch('lookups/:kind/:id')
  renameLookup(
    @Param() params: LookupKindParam,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: LookupRenameDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.companies.renameLookup(params.kind, id, body, actor.userId, meta);
  }

  @RequirePermission(masterDataPermissions.manage)
  @Delete('lookups/:kind/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeLookup(
    @Param() params: LookupKindParam,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.companies.removeLookup(params.kind, id, actor.userId, meta);
  }

  @RequirePermission(masterDataPermissions.manage)
  @Post('companies')
  createCompany(
    @Body() body: CreateCompanyDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.masterData.createCompany(body, actor.userId, meta);
  }

  @RequirePermission(masterDataPermissions.manage)
  @Post('companies/:id/aliases')
  addAlias(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AddAliasDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.masterData.addAlias(id, body.alias, actor.userId, meta);
  }

  @RequirePermission(masterDataPermissions.manage)
  @Get('memberships')
  memberships(@Query() query: MembershipReviewQueryDto) {
    return this.mine.listForReview(query);
  }

  @RequirePermission(masterDataPermissions.manage)
  @Post('memberships/:id/verify')
  verify(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReviewMembershipDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.mine.review(id, 'VERIFIED', body.reason ?? null, actor.userId, meta);
  }

  @RequirePermission(masterDataPermissions.manage)
  @Post('memberships/:id/reject')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReviewMembershipDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.mine.review(id, 'REJECTED', body.reason ?? null, actor.userId, meta);
  }

  @RequirePermission(masterDataPermissions.manage)
  @Post('groups')
  createGroup(
    @Body() body: CreateGroupDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.masterData.createGroup(body, actor.userId, meta);
  }

  /** Group logo: shown on the badges of verified members. */
  @RequirePermission(masterDataPermissions.manage)
  @Put('groups/:id/logo')
  @ImageUpload()
  async uploadGroupLogo(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: UploadedImageFile,
  ) {
    const fileId = await this.files.saveImage(file);
    return this.masterData.setGroupLogo(id, fileId);
  }

  @RequirePermission(masterDataPermissions.manage)
  @Delete('groups/:id/logo')
  removeGroupLogo(@Param('id', ParseUUIDPipe) id: string) {
    return this.masterData.setGroupLogo(id, null);
  }

  @RequirePermission(masterDataPermissions.manage)
  @Post('groups/:id/chapters')
  addChapter(@Param('id', ParseUUIDPipe) id: string, @Body() body: CreateChapterDto) {
    return this.masterData.addChapter(id, body.cityId, body.name);
  }

  @RequirePermission(masterDataPermissions.manage)
  @Post('categories')
  async createCategory(
    @Body() body: CreateCategoryDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    const category = await this.masterData.createCategory(body.name, actor.userId, meta);
    this.reader.invalidateLookups();
    return category;
  }

  /** Clears the cached lookup lists after direct database changes. */
  @RequirePermission(masterDataPermissions.manage)
  @Post('lookups/refresh')
  refreshLookups() {
    this.reader.invalidateLookups();
    return { refreshed: true };
  }
}
