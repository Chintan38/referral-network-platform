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
import { PersonalDataRegistry } from './personal-data.registry.js';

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
  /** Only users holding this role, for example ADMIN. */
  role?: string;
}

export interface ProfileUpdate {
  fullName?: string;
  locale?: string;
  timezone?: string;
  designation?: string | null;
  cityId?: string | null;
  bio?: string | null;
  phone?: string | null;
  languages?: string[];
  leaderboardOptOut?: boolean;
  emailNotifications?: boolean;
}

/** What other modules may know about a person. Never includes the email address. */
export interface PersonProfile {
  userId: string;
  fullName: string | null;
  designation: string | null;
  cityId: string | null;
  bio: string | null;
  languages: string[];
  leaderboardOptOut: boolean;
  emailNotifications: boolean;
  photoFileId: string | null;
  /** An admin verified this member. */
  verified: boolean;
  active: boolean;
  lastLoginAt: Date | null;
}

const profileSelect = {
  fullName: true,
  locale: true,
  timezone: true,
  designation: true,
  cityId: true,
  bio: true,
  phone: true,
  languages: true,
  leaderboardOptOut: true,
  emailNotifications: true,
  photoFileId: true,
  verifiedAt: true,
} satisfies Prisma.ProfileSelect;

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
  profile: { select: profileSelect },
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
    private readonly personalData: PersonalDataRegistry,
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
    if (update.phone) {
      const taken = await this.db.profile.findFirst({
        where: { phone: update.phone, userId: { not: userId }, deletedAt: undefined },
        select: { id: true },
      });
      if (taken) {
        throw new ApiError(
          HttpStatus.CONFLICT,
          'PHONE_TAKEN',
          'This phone number is already on another profile',
        );
      }
    }
    try {
      await this.db.profile.upsert({
        where: { userId },
        create: { userId, ...update },
        update,
      });
    } catch (error) {
      // city_id references the master city list; an unknown id violates the foreign key.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
        throw new ApiError(HttpStatus.BAD_REQUEST, 'CITY_NOT_FOUND', 'Unknown city');
      }
      throw error;
    }
    await this.events.publish(
      null,
      'user.profile_updated',
      { userId },
      { actorUserId: userId, aggregateType: 'user', aggregateId: userId },
    );
    return this.getMe(userId);
  }

  /**
   * Sets (or with null removes) the profile photo and returns the previous file id, which the
   * caller deletes from storage.
   */
  async setPhoto(userId: string, photoFileId: string | null): Promise<string | null> {
    const previous = await this.db.profile.findUnique({
      where: { userId },
      select: { photoFileId: true },
    });
    await this.db.profile.upsert({
      where: { userId },
      create: { userId, photoFileId },
      update: { photoFileId },
    });
    await this.events.publish(
      null,
      'user.profile_updated',
      { userId },
      { actorUserId: userId, aggregateType: 'user', aggregateId: userId },
    );
    return previous?.photoFileId ?? null;
  }

  /**
   * Active members whose name matches the text, for the member directory. Never matches on
   * email or phone.
   */
  async searchMemberIds(text: string, limit: number): Promise<string[]> {
    const rows = await this.db.profile.findMany({
      where: {
        fullName: { contains: text, mode: 'insensitive' },
        user: { status: 'ACTIVE', deletedAt: null },
      },
      take: limit,
      select: { userId: true },
    });
    return rows.map((row) => row.userId);
  }

  /** Ids of active members who live in the city (for ranks within a city). */
  async activeMemberIdsInCity(cityId: string, limit: number): Promise<string[]> {
    const rows = await this.db.profile.findMany({
      where: { cityId, user: { status: 'ACTIVE', deletedAt: null } },
      take: limit,
      select: { userId: true },
    });
    return rows.map((row) => row.userId);
  }

  /** Ids of active members, newest first, for browsing the member directory. */
  async activeMemberIds(limit: number): Promise<string[]> {
    const rows = await this.db.user.findMany({
      where: { status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /** Profiles of active and pending users by id. Erased users are missing from the map. */
  async profiles(userIds: string[]): Promise<Map<string, PersonProfile>> {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return new Map();
    const users = await this.db.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, status: true, lastLoginAt: true, profile: { select: profileSelect } },
    });
    return new Map(
      users.map((u) => [
        u.id,
        {
          userId: u.id,
          fullName: u.profile?.fullName ?? null,
          designation: u.profile?.designation ?? null,
          cityId: u.profile?.cityId ?? null,
          bio: u.profile?.bio ?? null,
          languages: u.profile?.languages ?? [],
          leaderboardOptOut: u.profile?.leaderboardOptOut ?? false,
          emailNotifications: u.profile?.emailNotifications ?? true,
          photoFileId: u.profile?.photoFileId ?? null,
          verified: Boolean(u.profile?.verifiedAt),
          active: u.status === 'ACTIVE',
          lastLoginAt: u.lastLoginAt,
        },
      ]),
    );
  }

  /** Email address for notifications. Only for delivering messages; never returned by APIs. */
  async emailOf(userId: string): Promise<string | null> {
    const user = await this.db.user.findUnique({ where: { id: userId }, select: { email: true } });
    return user?.email ?? null;
  }

  /** Everything the platform stores about the user, for the DPDP data export. */
  async exportData(userId: string) {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        status: true,
        emailVerifiedAt: true,
        lastLoginAt: true,
        createdAt: true,
        profile: { select: profileSelect },
        notifications: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'desc' },
          select: { type: true, title: true, body: true, readAt: true, createdAt: true },
        },
      },
    });
    if (!user) throw new ApiError(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND', 'User not found');
    return {
      exportedAt: new Date().toISOString(),
      account: {
        id: user.id,
        email: user.email,
        status: user.status,
        emailVerifiedAt: user.emailVerifiedAt,
        lastLoginAt: user.lastLoginAt,
        createdAt: user.createdAt,
      },
      profile: user.profile,
      notifications: user.notifications,
      modules: await this.personalData.exportAll(userId),
    };
  }

  /**
   * Erases the user's personal data (DPDP "delete my data"): every module erases its own data,
   * then the account is anonymised and closed. Audit log entries are kept as required by law.
   */
  async erase(userId: string, meta: Partial<RequestMeta> = {}): Promise<void> {
    const user = await this.findById(userId);
    if (!user) throw new ApiError(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND', 'User not found');
    if (user.userRoles.some((grant) => grant.role.key === 'SUPER_ADMIN')) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'ERASE_SUPER_ADMIN',
        'A Super Admin account cannot be erased. Ask another Super Admin to revoke the role first.',
      );
    }
    await this.personalData.eraseAll(userId);
    const now = new Date();
    await this.db.$transaction(async (tx) => {
      await tx.notification.deleteMany({ where: { userId } });
      await tx.profile.updateMany({
        where: { userId },
        data: {
          fullName: null,
          designation: null,
          cityId: null,
          bio: null,
          phone: null,
          languages: [],
          photoFileId: null,
          deletedAt: now,
        },
      });
      await tx.userRole.updateMany({
        where: { userId, deletedAt: null },
        data: { deletedAt: now },
      });
      await tx.user.update({
        where: { id: userId },
        data: { email: `erased+${userId}@erased.invalid`, status: 'BLOCKED', deletedAt: now },
      });
      await this.audit.record(
        {
          actorUserId: userId,
          action: 'user.erased',
          entityType: 'user',
          entityId: userId,
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
        tx,
      );
      await this.events.publish(
        tx,
        'user.erased',
        { userId },
        { actorUserId: userId, aggregateType: 'user', aggregateId: userId },
      );
    });
    await this.authz.invalidateUser(userId);
  }

  /** Admin: marks the member as verified (or removes the mark). */
  async setVerified(
    userId: string,
    verified: boolean,
    actorUserId: string,
    meta: Partial<RequestMeta> = {},
  ): Promise<void> {
    const user = await this.findById(userId);
    if (!user) throw new ApiError(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND', 'User not found');
    await this.db.$transaction(async (tx) => {
      await tx.profile.upsert({
        where: { userId },
        create: {
          userId,
          verifiedAt: verified ? new Date() : null,
          verifiedById: verified ? actorUserId : null,
        },
        update: {
          verifiedAt: verified ? new Date() : null,
          verifiedById: verified ? actorUserId : null,
        },
      });
      await this.audit.record(
        {
          actorUserId,
          action: verified ? 'user.verified' : 'user.unverified',
          entityType: 'user',
          entityId: userId,
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
        tx,
      );
    });
  }

  /** Counts for the admin overview. */
  async stats(): Promise<{
    total: number;
    active: number;
    pendingApproval: number;
    blocked: number;
    newLast30Days: number;
    activeLast30Days: number;
    verified: number;
  }> {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const [byStatus, newLast30Days, activeLast30Days, verified] = await Promise.all([
      this.db.user.groupBy({ by: ['status'], _count: { _all: true } }),
      this.db.user.count({ where: { createdAt: { gte: since } } }),
      this.db.user.count({ where: { lastLoginAt: { gte: since }, status: 'ACTIVE' } }),
      this.db.profile.count({ where: { verifiedAt: { not: null } } }),
    ]);
    const count = (status: UserStatus) =>
      byStatus.find((row) => row.status === status)?._count._all ?? 0;
    return {
      total: byStatus.reduce((sum, row) => sum + row._count._all, 0),
      active: count('ACTIVE'),
      pendingApproval: count('PENDING_APPROVAL'),
      blocked: count('BLOCKED'),
      newLast30Days,
      activeLast30Days,
      verified,
    };
  }

  async search(query: UserSearch) {
    const term = query.search?.trim();
    const where: Prisma.UserWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.role
        ? { userRoles: { some: { deletedAt: null, role: { key: query.role } } } }
        : {}),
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
