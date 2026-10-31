import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermission, type AuthUser } from '../authz/decorators.js';
import { CORE_MODULE_KEY, corePermissions } from '../core.manifest.js';
import { ReqMeta, type RequestMeta } from '../http/request-meta.js';
import { ModuleScope } from '../modules/module-scope.decorator.js';
import { SetRolePermissionsDto } from './dto.js';
import { RolesService } from './roles.service.js';

@ApiTags('admin: roles')
@ApiBearerAuth()
@ModuleScope(CORE_MODULE_KEY)
@Controller('admin')
export class AdminRolesController {
  constructor(private readonly roles: RolesService) {}

  @RequirePermission(corePermissions.roleRead)
  @Get('roles')
  async list() {
    return { items: await this.roles.listRoles() };
  }

  @RequirePermission(corePermissions.roleRead)
  @Get('permissions')
  async permissions() {
    return { items: await this.roles.listPermissions() };
  }

  @RequirePermission(corePermissions.permissionManage)
  @Put('roles/:key/permissions')
  async setPermissions(
    @Param('key') key: string,
    @Body() body: SetRolePermissionsDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.roles.setRolePermissions(key, body.permissionKeys, actor.userId, meta);
    return { items: await this.roles.listRoles() };
  }
}
