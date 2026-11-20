import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { DOCUMENT_MAX_BYTES, IMAGE_MAX_BYTES, VIDEO_MAX_BYTES } from '@rnp/shared';
import { randomUUID } from 'node:crypto';
import { ApiError } from '../http/api-error.js';
import { FileStorage, type StoredObject } from './file-storage.js';

/** The part of a multer upload the platform uses. */
export interface UploadedImageFile {
  buffer: Buffer;
  mimetype: string;
  size: number;
}

/** Detects the image type from its first bytes; the browser-sent type is not trusted. */
export function detectImageType(buffer: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buffer.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function imageKey(fileId: string): string {
  return `images/${fileId}`;
}

function documentKey(fileId: string): string {
  return `documents/${fileId}`;
}

function videoKey(fileId: string): string {
  return `videos/${fileId}`;
}

/** MP4 (ISO base media, "ftyp" box) or WebM (EBML header), by content. */
export function detectVideoType(buffer: Buffer): 'video/mp4' | 'video/webm' | null {
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('latin1') === 'ftyp') {
    return 'video/mp4';
  }
  if (buffer.length >= 4 && buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) {
    return 'video/webm';
  }
  return null;
}

function isPdf(buffer: Buffer): boolean {
  return buffer.length >= 5 && buffer.subarray(0, 5).toString('latin1') === '%PDF-';
}

/**
 * Uploaded images (profile photos, company and group logos). Each upload gets a new random id,
 * so a URL never changes content and can be cached forever. Images are public: anyone with the
 * id can load them, and ids are only shown where the image itself is shown.
 */
@Injectable()
export class FilesService {
  private readonly logger = new Logger(FilesService.name);

  constructor(private readonly storage: FileStorage) {}

  /** Stores the image and returns its file id. */
  async saveImage(file: UploadedImageFile | undefined): Promise<string> {
    if (!file?.buffer?.length) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'FILE_REQUIRED', 'Choose an image to upload');
    }
    if (file.size > IMAGE_MAX_BYTES || file.buffer.length > IMAGE_MAX_BYTES) {
      throw new ApiError(
        HttpStatus.PAYLOAD_TOO_LARGE,
        'FILE_TOO_LARGE',
        `The image must be ${IMAGE_MAX_BYTES / 1024 / 1024} MB or smaller`,
      );
    }
    const type = detectImageType(file.buffer);
    if (!type) {
      throw new ApiError(
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        'FILE_TYPE_NOT_ALLOWED',
        'Upload a JPEG, PNG or WebP image',
      );
    }
    if (!this.storage.configured) {
      throw new ApiError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'FILE_STORAGE_NOT_CONFIGURED',
        'File uploads are not set up on this server yet',
      );
    }
    const id = randomUUID();
    await this.storage.put(imageKey(id), file.buffer, type);
    return id;
  }

  /** Stores an image or a PDF (checked by content) and returns its file id and kind. */
  async saveImageOrDocument(
    file: UploadedImageFile | undefined,
  ): Promise<{ id: string; kind: 'image' | 'document' }> {
    if (file?.buffer && isPdf(file.buffer)) {
      if (file.buffer.length > DOCUMENT_MAX_BYTES) {
        throw new ApiError(
          HttpStatus.PAYLOAD_TOO_LARGE,
          'FILE_TOO_LARGE',
          `The PDF must be ${DOCUMENT_MAX_BYTES / 1024 / 1024} MB or smaller`,
        );
      }
      if (!this.storage.configured) {
        throw new ApiError(
          HttpStatus.SERVICE_UNAVAILABLE,
          'FILE_STORAGE_NOT_CONFIGURED',
          'File uploads are not set up on this server yet',
        );
      }
      const id = randomUUID();
      await this.storage.put(documentKey(id), file.buffer, 'application/pdf');
      return { id, kind: 'document' };
    }
    return { id: await this.saveImage(file), kind: 'image' };
  }

  /** Stores an image or a short MP4/WebM video (checked by content) for backgrounds and covers. */
  async saveImageOrVideo(
    file: UploadedImageFile | undefined,
  ): Promise<{ id: string; kind: 'image' | 'video' }> {
    const video = file?.buffer ? detectVideoType(file.buffer) : null;
    if (!file || !video) return { id: await this.saveImage(file), kind: 'image' };
    if (file.buffer.length > VIDEO_MAX_BYTES) {
      throw new ApiError(
        HttpStatus.PAYLOAD_TOO_LARGE,
        'FILE_TOO_LARGE',
        `The video must be ${VIDEO_MAX_BYTES / 1024 / 1024} MB or smaller`,
      );
    }
    if (!this.storage.configured) {
      throw new ApiError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'FILE_STORAGE_NOT_CONFIGURED',
        'File uploads are not set up on this server yet',
      );
    }
    const id = randomUUID();
    await this.storage.put(videoKey(id), file.buffer, video);
    return { id, kind: 'video' };
  }

  async read(fileId: string): Promise<StoredObject | null> {
    if (!this.storage.configured) return null;
    return (
      (await this.storage.get(imageKey(fileId))) ??
      (await this.storage.get(documentKey(fileId))) ??
      (await this.storage.get(videoKey(fileId)))
    );
  }

  /** Best effort: a file that cannot be deleted now is only wasted space. */
  async remove(fileId: string | null | undefined): Promise<void> {
    if (!fileId || !this.storage.configured) return;
    try {
      await this.storage.delete(imageKey(fileId));
      await this.storage.delete(documentKey(fileId));
      await this.storage.delete(videoKey(fileId));
    } catch (error) {
      this.logger.warn(`Could not delete file ${fileId}: ${(error as Error).message}`);
    }
  }
}
