import { applyDecorators, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes } from '@nestjs/swagger';
import { IMAGE_MAX_BYTES } from '@rnp/shared';

/**
 * Accepts one image as multipart/form-data in the field "file". Read it with
 * `@UploadedFile() file: UploadedImageFile` and pass it to FilesService.saveImage.
 */
export function ImageUpload(maxBytes: number = IMAGE_MAX_BYTES): MethodDecorator {
  return applyDecorators(
    UseInterceptors(
      FileInterceptor('file', {
        // One byte over the limit so FilesService reports the size with a clear message.
        limits: { fileSize: maxBytes + 1, files: 1, fields: 0 },
      }),
    ),
    ApiConsumes('multipart/form-data'),
    ApiBody({
      schema: {
        type: 'object',
        required: ['file'],
        properties: { file: { type: 'string', format: 'binary' } },
      },
    }),
  );
}
