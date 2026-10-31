import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Prisma, type UserStatus } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { AuthorizationService } from '../authz/authorization.service.js';
import type { Db } from '../database/prisma.js';
import { EventBus } from '../events/event-bus.service.js';
import { ApiError } from '../http/api-error.js';
import { pageArgs, type Paginated, type PageQueryDto } from '../http/pagination.js';
import type { RequestMeta } from '../http/request-meta.js';
import { GLOBAL_SCOPE_ID, GLOBAL_SCOPE_TYPE, PRISMA } from '../tokens.js';

export type RegistrationMethod = 'email_otp' | 'admin' | 'seed';

export interface RegisterOptions {
  method: RegistrationMethod;
  status: UserStatus;
  fullName?: string | null;
  actorUserId?: string | null;
  meta?: Partial<RequestMeta>;
}

export interface UserSearch extends PageQueryDto {
  search?: string;
  status?: UserStatus;
}

export interface ProfileUpdate {
  fullName?: string;
  locale?: string;
  timezone?: string;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

const userSummarySelect = {
  id: true,
  email: true,
  status: true,
  emailVerifiedAt: true,
  lastLoginAt: true,
  createdAt: true,
  profile: { select: { fullName: true, locale: true, timezone: true } },
  userRoles: {
    where: { deletedAt: null },
    select: {
      scopeType: true,
      scopeId: true,
      createdAt: true,
      role: { select: { key: true, name: true } },
    },
  },
} satisfies Prisma.UserSelect;

/**
 * Public service interface for users. Other modules use this service; they never query the
 * users or profiles tables directly.
 */
@Injectable()
export class UsersService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly events: EventBus,
    private readonly audit: AuditService,
    private readonly authz: AuthorizationService,
  ) {}

  async findById(id: string) {
    return this.db.user.findUnique({ where: { id }, select: userSummarySelect });
  }

  async findByEmail(email: string) {
    return this.db.user.findUnique({
      where: { email: normalizeEmail(email) },
      select: userSummarySelect,
    });
  }

  /**
   * Creates the user, an empty profile and the USER role in one transaction and publishes
   * `user.registered`. Returns the existing user if the email was registered concurrently.
   */
  async register(email: string, options: RegisterOptions) {
    const normalized = normalizeEmail(email);
    try {
      const userId = await this.db.$transaction(async (tx) => {
        const userRole = await tx.role.findUnique({ where: { key: 'USER' }, select: { id: true } });
        if (!userRole) throw new Error('System role USER is missing; module sync has not run');
        const user = await tx.user.create({
          data: {
            email: normalized,
            status: options.status,
            emailVerifiedAt: options.method === 'email_otp' ? new Date() : null,
            profile: { create: { fullName: options.fullName ?? null } },
            userRoles: {
              create: {
                roleId: userRole.id,
                scopeType: GLOBAL_SCOPE_TYPE,
                scopeId: GLOBAL_SCOPE_ID,
                grantedById: options.actorUserId ?? null,
              },
            },
          },
          select: { id: true },
        });
        await this.events.publish(
          tx,
          'user.registered',
          { userId: user.id, email: normalized, method: options.method },
          {
            actorUserId: options.actorUserId ?? user.id,
            aggregateType: 'user',
            aggregateId: user.id,
          },
        );
        await this.audit.record(
          {
            actorUserId: options.actorUserId ?? user.id,
            action: 'user.registered',
            entityType: 'user',
            entityId: user.id,
            metadata: { method: options.method, status: options.status },
            ip: options.meta?.ip ?? null,
            userAgent: options.meta?.userAgent ?? null,
          },
          tx,
        );
        return user.id;
      });
      return (await this.findById(userId))!;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existing = await this.findByEmail(normalized);
        if (existing) return existing;
      }
      throw error;
    }
  }

  async recordLogin(userId: string): Promise<void> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { emailVerifiedAt: true },
    });
    await this.db.user.update({
      where: { id: userId },
      data: {
        lastLoginAt: new Date(),
        ...(user?.emailVerifiedAt ? {} : { emailVerifiedAt: new Date() }),
      },
    });
  }

  async setStatus(
    userId: string,
    status: UserStatus,
    actorUserId: string,
    reason: string | null,
    meta: Partial<RequestMeta> = {},
  ) {
    if (userId === actorUserId) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'CANNOT_CHANGE_OWN_STATUS',
        'You cannot change your own status',
      );
    }
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { id: true, status: true },
    });
    if (!user) throw new ApiError(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND', 'User not found');
    if (user.status === status) return this.findById(userId);

    await this.db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { status } });
      await this.audit.record(
        {
          actorUserId,
          action: 'user.status_changed',
          entityType: 'user',
          entityId: userId,
          metadata: { from: user.status, to: status, reason },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
        tx,
      );
      await this.events.publish(
        tx,
        'user.status_changed',
        { userId, from: user.status, to: status, reason },
        { actorUserId, aggregateType: 'user', aggregateId: userId },
      );
    });
    await this.authz.invalidateUser(userId);
    return this.findById(userId);
  }

  async getMe(userId: string) {
    const user = await this.findById(userId);
    if (!user) throw new ApiError(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND', 'User not found');
    const ctx = await this.authz.getContext(userId);
    return {
      id: user.id,
      email: user.email,
      status: user.status,
      emailVerifiedAt: user.emailVerifiedAt,
      createdAt: user.createdAt,
      profile: user.profile,
      roles: ctx?.roles ?? [],
      permissions: ctx?.permissions ?? [],
    };
  }

  async updateProfile(userId: string, update: ProfileUpdate) {
    await this.db.profile.upsert({
      where: { userId },
      create: { userId, ...update },
      update,
    });
    return this.getMe(userId);
  }

  async search(query: UserSearch) {
    const term = query.search?.trim();
    const where: Prisma.UserWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(term
        ? {
            OR: [
              { email: { contains: term, mode: 'insensitive' } },
              { profile: { fullName: { contains: term, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.db.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...pageArgs(query),
        select: userSummarySelect,
      }),
      this.db.user.count({ where }),
    ]);
    const result: Paginated<(typeof items)[number]> = {
      items,
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
    return result;
  }
}
