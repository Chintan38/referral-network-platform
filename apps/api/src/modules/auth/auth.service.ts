import './auth.events.js';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  AccessTokenService,
  ApiError,
  AuditService,
  AuthorizationService,
  EventBus,
  RateLimiter,
  SettingsService,
  UsersService,
  type RequestMeta,
} from '../../core/index.js';
import { authSettings } from './auth.manifest.js';
import { IdentityChannelRegistry } from './identity/identity-channel.registry.js';
import { OtpService } from './otp.service.js';
import { SessionService, type IssuedSession } from './session.service.js';

export interface SignInResult {
  accessToken: string;
  expiresIn: number;
  isNewUser: boolean;
  session: IssuedSession;
  user: Awaited<ReturnType<UsersService['getMe']>>;
}

export interface RefreshResult {
  accessToken: string;
  expiresIn: number;
  session: IssuedSession;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly identities: IdentityChannelRegistry,
    private readonly otp: OtpService,
    private readonly sessions: SessionService,
    private readonly users: UsersService,
    private readonly authz: AuthorizationService,
    private readonly tokens: AccessTokenService,
    private readonly settings: SettingsService,
    private readonly rateLimiter: RateLimiter,
    private readonly events: EventBus,
    private readonly audit: AuditService,
  ) {}

  /**
   * Sends a sign-in code. The response is the same whether or not the email belongs to an
   * account, so the endpoint cannot be used to discover registered emails.
   */
  async requestEmailOtp(rawEmail: string, meta: Partial<RequestMeta>) {
    const channel = this.identities.get('EMAIL');
    const email = channel.normalize(rawEmail);
    if (!channel.isValid(email)) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'EMAIL_INVALID', 'Enter a valid email address');
    }

    const ipLimit = await this.settings.getNumber(authSettings.otpMaxRequestsPerIpPerHour);
    const ipCheck = await this.rateLimiter.consume(
      `otp-request:${meta.ip ?? 'unknown'}`,
      ipLimit,
      3600,
    );
    if (!ipCheck.allowed) {
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'RATE_LIMITED',
        'Too many requests. Try again later.',
        {
          retryAfterSeconds: ipCheck.retryAfterSeconds,
        },
      );
    }

    const issued = await this.otp.issue(channel, email, 'LOGIN', meta);

    const user = await this.users.findByEmail(email);
    const registrationOpen = await this.settings.getBoolean(authSettings.registrationEnabled);
    const deliver = user ? user.status !== 'BLOCKED' : registrationOpen;
    if (deliver) {
      await channel.deliverCode(
        email,
        issued.code,
        issued.expiresInSeconds / 60,
        user?.profile?.locale,
      );
    } else {
      this.logger.debug('OTP requested for an address that cannot sign in; no email sent');
    }
    return {
      status: 'sent' as const,
      expiresInSeconds: issued.expiresInSeconds,
      resendAfterSeconds: issued.resendAfterSeconds,
    };
  }

  async verifyEmailOtp(
    rawEmail: string,
    code: string,
    meta: Partial<RequestMeta>,
  ): Promise<SignInResult> {
    const channel = this.identities.get('EMAIL');
    const email = channel.normalize(rawEmail);

    const ipLimit = await this.settings.getNumber(authSettings.otpMaxVerificationsPerIpPerHour);
    const ipCheck = await this.rateLimiter.consume(
      `otp-verify:${meta.ip ?? 'unknown'}`,
      ipLimit,
      3600,
    );
    if (!ipCheck.allowed) {
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'RATE_LIMITED',
        'Too many attempts. Try again later.',
        {
          retryAfterSeconds: ipCheck.retryAfterSeconds,
        },
      );
    }

    await this.otp.verify(channel, email, 'LOGIN', code);

    let user = await this.users.findByEmail(email);
    let isNewUser = false;
    if (user?.status === 'BLOCKED') {
      throw new ApiError(HttpStatus.FORBIDDEN, 'ACCOUNT_BLOCKED', 'This account is blocked');
    }
    if (!user) {
      if (!(await this.settings.getBoolean(authSettings.registrationEnabled))) {
        throw new ApiError(
          HttpStatus.FORBIDDEN,
          'REGISTRATION_DISABLED',
          'New registrations are closed',
        );
      }
      const requireApproval = await this.settings.getBoolean(authSettings.requireApproval);
      user = await this.users.register(email, {
        method: 'email_otp',
        status: requireApproval ? 'PENDING_APPROVAL' : 'ACTIVE',
        meta,
      });
      isNewUser = true;
    }

    await this.users.recordLogin(user.id);
    const ttlDays = await this.settings.getNumber(authSettings.refreshTokenTtlDays);
    const session = await this.sessions.create(user.id, ttlDays, meta);
    const { accessToken, expiresIn } = await this.issueAccessToken(user.id, session.sessionId);

    await this.events.publish(
      null,
      'user.logged_in',
      { userId: user.id, sessionId: session.sessionId, method: 'email_otp' },
      { actorUserId: user.id, aggregateType: 'user', aggregateId: user.id },
    );
    await this.markActive(user.id);
    await this.audit.record({
      actorUserId: user.id,
      action: 'auth.login',
      entityType: 'user',
      entityId: user.id,
      metadata: { method: 'email_otp', newUser: isNewUser },
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    });

    return { accessToken, expiresIn, isNewUser, session, user: await this.users.getMe(user.id) };
  }

  async refresh(token: string | undefined, meta: Partial<RequestMeta>): Promise<RefreshResult> {
    const ttlDays = await this.settings.getNumber(authSettings.refreshTokenTtlDays);
    const session = await this.sessions.rotate(token, ttlDays, meta);
    const ctx = await this.authz.getContext(session.userId);
    if (!ctx || ctx.status === 'BLOCKED') {
      await this.sessions.revokeFamily(session.familyId, 'USER_BLOCKED');
      throw new ApiError(HttpStatus.UNAUTHORIZED, 'ACCOUNT_BLOCKED', 'This account is blocked');
    }
    const { accessToken, expiresIn } = await this.issueAccessToken(
      session.userId,
      session.sessionId,
    );
    await this.markActive(session.userId);
    return { accessToken, expiresIn, session };
  }

  async logout(token: string | undefined, meta: Partial<RequestMeta>): Promise<void> {
    const userId = await this.sessions.revokeByToken(token, 'LOGOUT');
    if (userId) {
      await this.audit.record({
        actorUserId: userId,
        action: 'auth.logout',
        entityType: 'user',
        entityId: userId,
        ip: meta.ip ?? null,
        userAgent: meta.userAgent ?? null,
      });
    }
  }

  /** Publishes user.active the first time a member is seen on a day (India time). */
  private async markActive(userId: string): Promise<void> {
    const day = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
    const first = await this.rateLimiter.consume(`active:${userId}:${day}`, 1, 2 * 86_400);
    if (!first.allowed) return;
    await this.events.publish(
      null,
      'user.active',
      { userId, day },
      { actorUserId: userId, aggregateType: 'user', aggregateId: userId },
    );
  }

  private async issueAccessToken(userId: string, sessionId: string) {
    const minutes = await this.settings.getNumber(authSettings.accessTokenTtlMinutes);
    return {
      accessToken: this.tokens.sign(userId, sessionId, minutes * 60),
      expiresIn: minutes * 60,
    };
  }
}
