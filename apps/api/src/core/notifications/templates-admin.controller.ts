import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { CurrentUser, RequirePermission, type AuthUser } from '../authz/decorators.js';
import { CORE_MODULE_KEY, corePermissions } from '../core.manifest.js';
import { ReqMeta, type RequestMeta } from '../http/request-meta.js';
import { ModuleScope } from '../modules/module-scope.decorator.js';
import { MessageTemplatesService } from './message-templates.service.js';

export class UpdateTemplateDto {
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  subject?: string | null;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(20_000)
  bodyText!: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(100_000)
  bodyHtml?: string | null;
}

@ApiTags('admin: message templates')
@ApiBearerAuth()
@ModuleScope(CORE_MODULE_KEY)
@Controller('admin/message-templates')
export class TemplatesAdminController {
  constructor(private readonly templates: MessageTemplatesService) {}

  @RequirePermission(corePermissions.templateManage)
  @Get()
  async list() {
    return { items: await this.templates.list() };
  }

  @RequirePermission(corePermissions.templateManage)
  @Put(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateTemplateDto,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.templates.update(
      id,
      { subject: body.subject ?? null, bodyText: body.bodyText, bodyHtml: body.bodyHtml ?? null },
      actor.userId,
      meta,
    );
  }

  @RequirePermission(corePermissions.templateManage)
  @Post(':id/reset')
  @HttpCode(HttpStatus.OK)
  reset(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.templates.reset(id, actor.userId, meta);
  }
}
