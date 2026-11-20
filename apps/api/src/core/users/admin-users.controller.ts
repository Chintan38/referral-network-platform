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
import { AuthorizationService } from '../authz/authorization.service.js';
import { CurrentUser, RequirePermission, type AuthUser } from '../authz/decorators.js';
import { CORE_MODULE_KEY, corePermissions } from '../core.manifest.js';
import { ApiError } from '../http/api-error.js';
import { ReqMeta, type RequestMeta } from '../http/request-meta.js';
import { ModuleScope } from '../modules/module-scope.decorator.js';
import { CreateUserDto, GrantRoleDto, SetStatusDto, SetVerifiedDto, UserSearchDto } from './dto.js';
import { RolesService } from './roles.service.js';
import { UsersService } from './users.service.js';

@ApiTags('admin: users')
@ApiBearerAuth()
@ModuleScope(CORE_MODULE_KEY)
@Controller('admin/users')
export class AdminUsersController {
  constructor(
    private readonly users: UsersService,
    private readonly roles: RolesService,
    private readonly authz: AuthorizationService,
  ) {}

  @RequirePermission(corePermissions.userRead)
  @Get()
  search(@Query() query: UserSearchDto) {
    return this.users.search(query);
  }

  @RequirePermission(corePermissions.userCreate)
  @Post()
  async create(
    @Body() body: CreateUserDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    if (await this.users.findByEmail(body.email)) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'EMAIL_IN_USE',
        'A user with this email already exists',
      );
    }
    if (body.roleKey && !this.authz.contextCan(actor.context, corePermissions.roleAssign)) {
      throw new ApiError(HttpStatus.FORBIDDEN, 'PERMISSION_DENIED', 'You do not have permission', {
        missing: [corePermissions.roleAssign],
      });
    }
    const user = await this.users.register(body.email, {
      method: 'admin',
      status: 'ACTIVE',
      fullName: body.fullName ?? null,
      actorUserId: actor.userId,
      meta,
    });
    if (body.roleKey && body.roleKey !== 'USER') {
      await this.roles.grant(user.id, body.roleKey, actor.userId, undefined, meta);
    }
    return this.users.findById(user.id);
  }

  @RequirePermission(corePermissions.userRead)
  @Get(':id')
  async detail(@Param('id', ParseUUIDPipe) id: string) {
    const user = await this.users.findById(id);
    if (!user) throw new ApiError(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND', 'User not found');
    return user;
  }

  @RequirePermission(corePermissions.userManage)
  @Patch(':id/status')
  setStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetStatusDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.users.setStatus(id, body.status, actor.userId, body.reason ?? null, meta);
  }

  @RequirePermission(corePermissions.userManage)
  @Patch(':id/verification')
  async setVerified(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetVerifiedDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.users.setVerified(id, body.verified, actor.userId, meta);
    return this.users.findById(id);
  }

  @RequirePermission(corePermissions.roleAssign)
  @Post(':id/roles')
  @HttpCode(HttpStatus.OK)
  async grantRole(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: GrantRoleDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.roles.grant(id, body.roleKey, actor.userId, undefined, meta);
    return this.users.findById(id);
  }

  @RequirePermission(corePermissions.roleAssign)
  @Delete(':id/roles/:roleKey')
  async revokeRole(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('roleKey') roleKey: string,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.roles.revoke(id, roleKey, actor.userId, undefined, meta);
    return this.users.findById(id);
  }
}
