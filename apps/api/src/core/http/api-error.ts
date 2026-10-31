import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * HTTP error with a stable machine-readable code, for example OTP_INVALID.
 * The web app switches on `code`; `message` is for humans.
 */
export class ApiError extends HttpException {
  constructor(
    status: HttpStatus,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super({ statusCode: status, code, message, ...(details ? { details } : {}) }, status);
  }
}
