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
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { CurrentUser, ModuleScope, RequirePermission, type AuthUser } from '../../core/index.js';
import { GROUPS_MODULE_KEY, groupsPermissions } from './groups.manifest.js';
import { GroupsService } from './groups.service.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

class AnnouncementQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  cityId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  chapterId?: string;
}

class CreateAnnouncementDto {
  @ApiProperty({ example: 'Visitors day on 15 November' })
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(150)
  title!: string;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(4000)
  body!: string;

  @ApiPropertyOptional({ description: 'Only members in this city' })
  @IsOptional()
  @IsUUID()
  cityId?: string;

  @ApiPropertyOptional({ description: 'Only members of this chapter' })
  @IsOptional()
  @IsUUID()
  chapterId?: string;

  @ApiPropertyOptional({ description: 'Keep at the top' })
  @IsOptional()
  @IsBoolean()
  pinned?: boolean;
}

@ApiTags('groups')
@ApiBearerAuth()
@ModuleScope(GROUPS_MODULE_KEY)
@Controller('groups')
export class GroupsController {
  constructor(private readonly groups: GroupsService) {}

  @Get(':id')
  space(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.groups.space(user.userId, id);
  }

  @Get(':id/announcements')
  async announcements(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: AnnouncementQueryDto,
  ) {
    return { items: await this.groups.announcements(user.userId, id, query) };
  }

  @RequirePermission(groupsPermissions.announce)
  @Post(':id/announcements')
  post(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CreateAnnouncementDto,
  ) {
    return this.groups.post(user.userId, id, body);
  }

  @RequirePermission(groupsPermissions.announce)
  @Delete('announcements/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.groups.remove(id);
  }
}
