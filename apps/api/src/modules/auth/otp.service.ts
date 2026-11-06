import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ApiError,
  CryptoService,
  ENV,
  PRISMA,
  SettingsService,
  type Db,
  type Env,
  type RequestMeta,
} from '../../core/index.js';
import { authSettings } from './auth.manifest.js';
import type { IdentityChannel } from './identity/identity-channel.js';

export const OTP_LENGTH = 6;
export type OtpPurpose = 'LOGIN';

export interface IssuedOtp {
  code: string;
  expiresInSeconds: number;
  resendAfterSeconds: number;
}

/**
 * Issues and verifies one-time codes. Only an HMAC (with a server-side pepper) of each code is
 * stored. A new code invalidates older ones; each code allows a limited number of attempts.
 */
@Injectable()
export class OtpService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    private readonly crypto: CryptoService,
    private readonly settings: SettingsService,
  ) {}

  private hash(channel: string, purpose: string, identifier: string, code: string): string {
    return this.crypto.hmacSha256(
      this.env.OTP_PEPPER,
      `${channel}:${purpose}:${identifier}:${code}`,
    );
  }

  /** Enforces cooldown and hourly limits, then stores a fresh code and returns it. */
  async issue(
    channel: IdentityChannel,
    identifier: string,
    purpose: OtpPurpose,
    meta: Partial<RequestMeta>,
  ): Promise<IssuedOtp> {
    const ttlMinutes = await this.settings.getNumber(authSettings.otpTtlMinutes);
    const maxAttempts = await this.settings.getNumber(authSettings.otpMaxAttempts);
    const cooldownSeconds = await this.settings.getNumber(authSettings.otpResendCooldownSeconds);
    const maxPerHour = await this.settings.getNumber(authSettings.otpMaxRequestsPerHour);

    const now = Date.now();
    const latest = await this.db.otpCode.findFirst({
      where: { channel: channel.key, identifier, purpose },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    if (latest) {
      const waitMs = latest.createdAt.getTime() + cooldownSeconds * 1000 - now;
      if (waitMs > 0) {
        const retryAfterSeconds = Math.ceil(waitMs / 1000);
        throw new ApiError(
          HttpStatus.TOO_MANY_REQUESTS,
          'OTP_COOLDOWN',
          `Please wait ${retryAfterSeconds} seconds before requesting another code`,
          { retryAfterSeconds },
        );
      }
    }
    const lastHour = await this.db.otpCode.count({
      where: { channel: channel.key, identifier, createdAt: { gte: new Date(now - 3600_000) } },
    });
    if (lastHour >= maxPerHour) {
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'OTP_RATE_LIMITED',
        'Too many codes requested. Try again later.',
        { retryAfterSeconds: 3600 },
      );
    }

    const code = this.crypto.numericCode(OTP_LENGTH);
    await this.db.$transaction([
      this.db.otpCode.updateMany({
        where: { channel: channel.key, identifier, purpose, consumedAt: null, invalidatedAt: null },
        data: { invalidatedAt: new Date() },
      }),
      this.db.otpCode.create({
        data: {
          channel: channel.key,
          identifier,
          purpose,
          codeHash: this.hash(channel.key, purpose, identifier, code),
          expiresAt: new Date(now + ttlMinutes * 60_000),
          maxAttempts,
          requestIp: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      }),
    ]);
    return { code, expiresInSeconds: ttlMinutes * 60, resendAfterSeconds: cooldownSeconds };
  }

  /** Consumes the code or throws OTP_INVALID / OTP_TOO_MANY_ATTEMPTS. */
  async verify(
    channel: IdentityChannel,
    identifier: string,
    purpose: OtpPurpose,
    code: string,
  ): Promise<void> {
    const invalid = (attemptsRemaining?: number) =>
      new ApiError(
        HttpStatus.UNAUTHORIZED,
        'OTP_INVALID',
        'The code is invalid or has expired',
        attemptsRemaining === undefined ? undefined : { attemptsRemaining },
      );

    const active = await this.db.otpCode.findFirst({
      where: { channel: channel.key, identifier, purpose, consumedAt: null, invalidatedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!active || active.expiresAt.getTime() <= Date.now()) throw invalid();

    // Count the attempt atomically before comparing, so parallel guesses cannot exceed the limit.
    const counted = await this.db.otpCode.updateMany({
      where: {
        id: active.id,
        attempts: { lt: active.maxAttempts },
        consumedAt: null,
        invalidatedAt: null,
      },
      data: { attempts: { increment: 1 } },
    });
    if (counted.count === 0) {
      await this.db.otpCode.update({
        where: { id: active.id },
        data: { invalidatedAt: new Date() },
      });
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'OTP_TOO_MANY_ATTEMPTS',
        'Too many wrong attempts. Request a new code.',
      );
    }
    const current = await this.db.otpCode.findUniqueOrThrow({
      where: { id: active.id },
      select: { attempts: true, maxAttempts: true },
    });

    const matches =
      /^\d+$/.test(code) &&
      code.length === OTP_LENGTH &&
      this.crypto.safeEqualHex(active.codeHash, this.hash(channel.key, purpose, identifier, code));
    if (!matches) {
      const remaining = current.maxAttempts - current.attempts;
      if (remaining <= 0) {
        await this.db.otpCode.update({
          where: { id: active.id },
          data: { invalidatedAt: new Date() },
        });
        throw new ApiError(
          HttpStatus.TOO_MANY_REQUESTS,
          'OTP_TOO_MANY_ATTEMPTS',
          'Too many wrong attempts. Request a new code.',
        );
      }
      throw invalid(remaining);
    }

    const consumed = await this.db.otpCode.updateMany({
      where: { id: active.id, consumedAt: null, invalidatedAt: null },
      data: { consumedAt: new Date() },
    });
    if (consumed.count === 0) throw invalid();
  }

  /** Data retention: removes codes older than the retention window. */
  /** Erasure: deletes sign-in codes (with request IP and device) sent to the address. */
  async deleteForEmail(email: string): Promise<number> {
    const result = await this.db.otpCode.deleteMany({ where: { identifier: email } });
    return result.count;
  }

  async purgeOlderThan(hours: number): Promise<number> {
    const result = await this.db.otpCode.deleteMany({
      where: { createdAt: { lt: new Date(Date.now() - hours * 3600_000) } },
    });
    return result.count;
  }
}
