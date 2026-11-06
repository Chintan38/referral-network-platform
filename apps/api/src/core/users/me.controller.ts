import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Put,
  UploadedFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, type AuthUser } from '../authz/decorators.js';
import { CORE_MODULE_KEY } from '../core.manifest.js';
import { ApiError } from '../http/api-error.js';
import { ReqMeta, type RequestMeta } from '../http/request-meta.js';
import { ModuleScope } from '../modules/module-scope.decorator.js';
import { FilesService, type UploadedImageFile } from '../storage/files.service.js';
import { ImageUpload } from '../storage/image-upload.js';
import { EraseAccountDto, UpdateProfileDto } from './dto.js';
import { normalizeEmail, UsersService } from './users.service.js';

@ApiTags('me')
@ApiBearerAuth()
@ModuleScope(CORE_MODULE_KEY)
@Controller('me')
export class MeController {
  constructor(
    private readonly users: UsersService,
    private readonly files: FilesService,
  ) {}

  @Get()
  me(@CurrentUser() user: AuthUser) {
    return this.users.getMe(user.userId);
  }

  @Patch('profile')
  updateProfile(@CurrentUser() user: AuthUser, @Body() body: UpdateProfileDto) {
    return this.users.updateProfile(user.userId, body);
  }

  /** Profile photo: JPEG, PNG or WebP up to 2 MB, multipart field "file". */
  @Put('photo')
  @ImageUpload()
  async uploadPhoto(@CurrentUser() user: AuthUser, @UploadedFile() file: UploadedImageFile) {
    const fileId = await this.files.saveImage(file);
    await this.files.remove(await this.users.setPhoto(user.userId, fileId));
    return this.users.getMe(user.userId);
  }

  @Delete('photo')
  async removePhoto(@CurrentUser() user: AuthUser) {
    await this.files.remove(await this.users.setPhoto(user.userId, null));
    return this.users.getMe(user.userId);
  }

  @Get('data-export')
  exportData(@CurrentUser() user: AuthUser) {
    return this.users.exportData(user.userId);
  }

  @Post('erase')
  @HttpCode(HttpStatus.NO_CONTENT)
  async erase(
    @CurrentUser() user: AuthUser,
    @Body() body: EraseAccountDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    const me = await this.users.findById(user.userId);
    if (!me || normalizeEmail(body.confirmEmail) !== me.email) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'CONFIRMATION_MISMATCH',
        'Type the email address of this account to confirm',
      );
    }
    const photo = (await this.users.profiles([user.userId])).get(user.userId)?.photoFileId;
    await this.users.erase(user.userId, meta);
    await this.files.remove(photo);
  }
}
