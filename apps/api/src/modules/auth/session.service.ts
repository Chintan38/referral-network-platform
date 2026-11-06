import { randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ApiError,
  AuditService,
  CryptoService,
  PRISMA,
  type Db,
  type RequestMeta,
} from '../../core/index.js';

/** Presenting a rotated token within this window is treated as a concurrent refresh, not theft. */
export const ROTATION_GRACE_MS = 30_000;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type RevokeReason =
  'ROTATED' | 'LOGOUT' | 'REVOKED_BY_USER' | 'REUSE_DETECTED' | 'USER_BLOCKED';

export interface IssuedSession {
  sessionId: string;
  familyId: string;
  userId: string;
  refreshToken: string;
  expiresAt: Date;
}

/**
 * Refresh-token sessions. Token format: "<sessionId>.<secret>"; only SHA-256(secret) is stored.
 * Every refresh rotates the token. A family groups the chain of rotations of one sign-in.
 */
@Injectable()
export class SessionService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
  ) {}

  private parse(token: string | undefined | null): { sessionId: string; secret: string } | null {
    if (!token || token.length > 200) return null;
    const separator = token.indexOf('.');
    if (separator <= 0) return null;
    const sessionId = token.slice(0, separator);
    const secret = token.slice(separator + 1);
    if (!UUID_PATTERN.test(sessionId) || secret.length < 32) return null;
    return { sessionId, secret };
  }

  async create(
    userId: string,
    ttlDays: number,
    meta: Partial<RequestMeta>,
    familyId?: string,
  ): Promise<IssuedSession> {
    const secret = this.crypto.randomToken(32);
    const expiresAt = new Date(Date.now() + ttlDays * 86_400_000);
    const session = await this.db.session.create({
      data: {
        userId,
        familyId: familyId ?? randomUUID(),
        refreshTokenHash: this.crypto.sha256(secret),
        expiresAt,
        ip: meta.ip ?? null,
        userAgent: meta.userAgent ?? null,
        lastUsedAt: new Date(),
      },
      select: { id: true, familyId: true },
    });
    return {
      sessionId: session.id,
      familyId: session.familyId,
      userId,
      refreshToken: `${session.id}.${secret}`,
      expiresAt,
    };
  }

  /**
   * Validates a refresh token and replaces it with a new one.
   * Errors: REFRESH_INVALID, REFRESH_EXPIRED, REFRESH_SUPERSEDED (retry with the newer cookie),
   * REFRESH_REUSED (an old token was replayed; the whole family is revoked).
   */
  async rotate(
    token: string | undefined,
    ttlDays: number,
    meta: Partial<RequestMeta>,
  ): Promise<IssuedSession> {
    const parsed = this.parse(token);
    if (!parsed)
      throw new ApiError(HttpStatus.UNAUTHORIZED, 'REFRESH_INVALID', 'Please sign in again');

    const session = await this.db.session.findUnique({ where: { id: parsed.sessionId } });
    if (
      !session ||
      !this.crypto.safeEqualHex(session.refreshTokenHash, this.crypto.sha256(parsed.secret))
    ) {
      throw new ApiError(HttpStatus.UNAUTHORIZED, 'REFRESH_INVALID', 'Please sign in again');
    }

    if (session.revokedAt) {
      if (session.revokedReason === 'ROTATED') {
        if (Date.now() - session.revokedAt.getTime() <= ROTATION_GRACE_MS) {
          throw new ApiError(
            HttpStatus.UNAUTHORIZED,
            'REFRESH_SUPERSEDED',
            'Session was refreshed in parallel',
          );
        }
        await this.revokeFamily(session.familyId, 'REUSE_DETECTED');
        await this.audit.record({
          actorUserId: session.userId,
          action: 'auth.refresh_reuse_detected',
          entityType: 'session',
          entityId: session.familyId,
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        });
        throw new ApiError(HttpStatus.UNAUTHORIZED, 'REFRESH_REUSED', 'Please sign in again');
      }
      throw new ApiError(HttpStatus.UNAUTHORIZED, 'REFRESH_INVALID', 'Please sign in again');
    }
    if (session.expiresAt.getTime() <= Date.now()) {
      throw new ApiError(HttpStatus.UNAUTHORIZED, 'REFRESH_EXPIRED', 'Please sign in again');
    }

    return this.db.$transaction(async (tx) => {
      const secret = this.crypto.randomToken(32);
      const expiresAt = new Date(Date.now() + ttlDays * 86_400_000);
      const next = await tx.session.create({
        data: {
          userId: session.userId,
          familyId: session.familyId,
          refreshTokenHash: this.crypto.sha256(secret),
          expiresAt,
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
          lastUsedAt: new Date(),
        },
        select: { id: true },
      });
      const revoked = await tx.session.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { revokedAt: new Date(), revokedReason: 'ROTATED', replacedById: next.id },
      });
      if (revoked.count === 0) {
        // Another request rotated this token between our read and write.
        throw new ApiError(
          HttpStatus.UNAUTHORIZED,
          'REFRESH_SUPERSEDED',
          'Session was refreshed in parallel',
        );
      }
      return {
        sessionId: next.id,
        familyId: session.familyId,
        userId: session.userId,
        refreshToken: `${next.id}.${secret}`,
        expiresAt,
      };
    });
  }

  /** Revokes the family of the presented token when the token is genuine. */
  async revokeByToken(token: string | undefined, reason: RevokeReason): Promise<string | null> {
    const parsed = this.parse(token);
    if (!parsed) return null;
    const session = await this.db.session.findUnique({ where: { id: parsed.sessionId } });
    if (
      !session ||
      !this.crypto.safeEqualHex(session.refreshTokenHash, this.crypto.sha256(parsed.secret))
    ) {
      return null;
    }
    await this.revokeFamily(session.familyId, reason);
    return session.userId;
  }

  async revokeFamily(familyId: string, reason: RevokeReason): Promise<number> {
    const result = await this.db.session.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    return result.count;
  }

  async revokeAllForUser(
    userId: string,
    reason: RevokeReason,
    exceptFamilyId?: string,
  ): Promise<number> {
    const result = await this.db.session.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptFamilyId ? { familyId: { not: exceptFamilyId } } : {}),
      },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    return result.count;
  }

  async familyOf(sessionId: string): Promise<string | null> {
    const session = await this.db.session.findUnique({
      where: { id: sessionId },
      select: { familyId: true },
    });
    return session?.familyId ?? null;
  }

  /** One entry per signed-in device (session family). */
  async listActive(userId: string, currentSessionId: string) {
    const active = await this.db.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastUsedAt: 'desc' },
      select: {
        id: true,
        familyId: true,
        ip: true,
        userAgent: true,
        lastUsedAt: true,
        expiresAt: true,
      },
    });
    if (active.length === 0) return [];
    const started = await this.db.session.groupBy({
      by: ['familyId'],
      where: { familyId: { in: active.map((s) => s.familyId) } },
      _min: { createdAt: true },
    });
    const currentFamily = await this.familyOf(currentSessionId);
    return active.map((s) => ({
      id: s.familyId,
      current: s.familyId === currentFamily,
      ip: s.ip,
      userAgent: s.userAgent,
      signedInAt: started.find((f) => f.familyId === s.familyId)?._min.createdAt ?? null,
      lastUsedAt: s.lastUsedAt,
      expiresAt: s.expiresAt,
    }));
  }

  /** Sign-in history for the personal data export. */
  async exportForUser(userId: string) {
    return this.db.session.findMany({
      where: { userId, deletedAt: undefined },
      orderBy: { createdAt: 'desc' },
      select: { ip: true, userAgent: true, createdAt: true, lastUsedAt: true, revokedAt: true },
    });
  }

  /** Erasure: signs the user out everywhere and deletes the IP and device history. */
  async deleteAllForUser(userId: string): Promise<number> {
    const result = await this.db.session.deleteMany({ where: { userId } });
    return result.count;
  }

  /** Data retention: removes sessions that expired more than `days` ago. */
  async purgeExpired(days: number): Promise<number> {
    const result = await this.db.session.deleteMany({
      where: { expiresAt: { lt: new Date(Date.now() - days * 86_400_000) } },
    });
    return result.count;
  }
}
