import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  ApiError,
  CurrentUser,
  ENV,
  ModuleScope,
  Public,
  ReqMeta,
  type AuthUser,
  type Env,
  type RequestMeta,
} from '../../core/index.js';
import { AUTH_MODULE_KEY } from './auth.manifest.js';
import { AuthService } from './auth.service.js';
import { RequestOtpDto, VerifyOtpDto } from './dto.js';
import { clearRefreshCookie, setRefreshCookie } from './refresh-cookie.js';
import { SessionService } from './session.service.js';

@ApiTags('auth')
@ModuleScope(AUTH_MODULE_KEY)
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Cookie-based endpoints accept requests only from configured web origins. */
  private assertOrigin(meta: RequestMeta): void {
    if (meta.origin && !this.env.WEB_ORIGINS.includes(meta.origin)) {
      throw new ApiError(HttpStatus.FORBIDDEN, 'ORIGIN_NOT_ALLOWED', 'Origin not allowed');
    }
  }

  private cookie(req: Request): string | undefined {
    const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
    return cookies?.[this.env.AUTH_COOKIE_NAME];
  }

  @Public()
  @Post('otp/request')
  @HttpCode(HttpStatus.ACCEPTED)
  request(@Body() body: RequestOtpDto, @ReqMeta() meta: RequestMeta) {
    return this.auth.requestEmailOtp(body.email, meta);
  }

  @Public()
  @Post('otp/verify')
  @HttpCode(HttpStatus.OK)
  async verify(
    @Body() body: VerifyOtpDto,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.assertOrigin(meta);
    const result = await this.auth.verifyEmailOtp(body.email, body.code, meta);
    setRefreshCookie(res, this.env, result.session.refreshToken, result.session.expiresAt);
    return {
      accessToken: result.accessToken,
      tokenType: 'Bearer',
      expiresIn: result.expiresIn,
      isNewUser: result.isNewUser,
      user: result.user,
    };
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.assertOrigin(meta);
    try {
      const result = await this.auth.refresh(this.cookie(req), meta);
      setRefreshCookie(res, this.env, result.session.refreshToken, result.session.expiresAt);
      return { accessToken: result.accessToken, tokenType: 'Bearer', expiresIn: result.expiresIn };
    } catch (error) {
      // Keep the cookie on a parallel refresh; the browser already holds the newer one.
      if (!(error instanceof ApiError && error.code === 'REFRESH_SUPERSEDED'))
        clearRefreshCookie(res, this.env);
      throw error;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() req: Request,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.assertOrigin(meta);
    await this.auth.logout(this.cookie(req), meta);
    clearRefreshCookie(res, this.env);
  }

  @ApiBearerAuth()
  @Get('sessions')
  async list(@CurrentUser() user: AuthUser) {
    return { items: await this.sessions.listActive(user.userId, user.sessionId) };
  }

  @ApiBearerAuth()
  @Delete('sessions/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revoke(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) familyId: string) {
    const active = await this.sessions.listActive(user.userId, user.sessionId);
    if (!active.some((s) => s.id === familyId)) {
      throw new ApiError(HttpStatus.NOT_FOUND, 'SESSION_NOT_FOUND', 'Session not found');
    }
    await this.sessions.revokeFamily(familyId, 'REVOKED_BY_USER');
  }

  @ApiBearerAuth()
  @Post('sessions/revoke-others')
  @HttpCode(HttpStatus.OK)
  async revokeOthers(@CurrentUser() user: AuthUser) {
    const family = await this.sessions.familyOf(user.sessionId);
    const revoked = await this.sessions.revokeAllForUser(
      user.userId,
      'REVOKED_BY_USER',
      family ?? undefined,
    );
    return { revoked };
  }
}
