import { Body, Controller, Get, HttpCode, HttpStatus, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsObject } from 'class-validator';
import { CurrentUser, Public, RequirePermission, type AuthUser } from '../authz/decorators.js';
import { CORE_MODULE_KEY, corePermissions } from '../core.manifest.js';
import { ReqMeta, type RequestMeta } from '../http/request-meta.js';
import { ModuleScope } from '../modules/module-scope.decorator.js';
import { SettingsService } from './settings.service.js';

export class UpdateSettingsDto {
  @ApiProperty({
    description: 'Map of setting key to new value. For secrets, null clears the value.',
    example: { 'platform.name': 'My Network', 'email.provider': 'smtp' },
  })
  @IsObject()
  values!: Record<string, unknown>;
}

@ApiTags('settings')
@ModuleScope(CORE_MODULE_KEY)
@Controller()
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Public()
  @Get('settings/public')
  publicSettings() {
    return this.settings.getPublic();
  }

  @ApiBearerAuth()
  @RequirePermission(corePermissions.settingsRead)
  @Get('admin/settings')
  async adminSettings() {
    return { groups: await this.settings.listForAdmin() };
  }

  @ApiBearerAuth()
  @RequirePermission(corePermissions.settingsManage)
  @Patch('admin/settings')
  @HttpCode(HttpStatus.OK)
  async update(
    @Body() body: UpdateSettingsDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    await this.settings.update(body.values, user.userId, meta);
    return { groups: await this.settings.listForAdmin() };
  }
}
