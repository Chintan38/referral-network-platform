import { Controller, Get, Headers, HttpStatus, Param, ParseUUIDPipe, Res } from '@nestjs/common';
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
  async get(
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
    @Headers('range') range?: string,
  ): Promise<void> {
    const file = await this.files.read(id);
    if (!file) throw new ApiError(HttpStatus.NOT_FOUND, 'FILE_NOT_FOUND', 'File not found');
    res.setHeader('content-type', file.contentType);
    res.setHeader('accept-ranges', 'bytes');
    // A file id never changes content: a replaced photo gets a new id.
    res.setHeader('cache-control', 'public, max-age=31536000, immutable');
    if (file.contentType === 'application/pdf') {
      // Browsers' built-in PDF viewers do not run under a "default-src 'none'" policy.
      res.setHeader('content-disposition', 'inline; filename="document.pdf"');
    } else {
      res.setHeader('content-security-policy', "default-src 'none'");
    }
    // Videos are read in ranges by browsers (Safari requires it).
    const match = range ? /^bytes=(\d*)-(\d*)$/.exec(range) : null;
    const size = file.body.length;
    if (match && (match[1] || match[2])) {
      const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
      const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
      if (start >= size || start > end) {
        res.status(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE);
        res.setHeader('content-range', `bytes */${size}`);
        res.end();
        return;
      }
      res.status(HttpStatus.PARTIAL_CONTENT);
      res.setHeader('content-range', `bytes ${start}-${end}/${size}`);
      res.setHeader('content-length', String(end - start + 1));
      res.end(file.body.subarray(start, end + 1));
      return;
    }
    res.setHeader('content-length', String(size));
    res.end(file.body);
  }
}
