import { Controller, Get, HttpStatus, Param, ParseUUIDPipe, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from '../authz/decorators.js';
import { CORE_MODULE_KEY } from '../core.manifest.js';
import { ApiError } from '../http/api-error.js';
import { ModuleScope } from '../modules/module-scope.decorator.js';
import { FilesService } from './files.service.js';

/** Serves uploaded images. Public so <img> tags work; ids are random and never listed. */
@ApiTags('files')
@ModuleScope(CORE_MODULE_KEY)
@Controller('files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Public()
  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response): Promise<void> {
    const file = await this.files.read(id);
    if (!file) throw new ApiError(HttpStatus.NOT_FOUND, 'FILE_NOT_FOUND', 'File not found');
    res.setHeader('content-type', file.contentType);
    res.setHeader('content-length', String(file.body.length));
    // A file id never changes content: a replaced photo gets a new id.
    res.setHeader('cache-control', 'public, max-age=31536000, immutable');
    res.setHeader('content-security-policy', "default-src 'none'");
    res.end(file.body);
  }
}
