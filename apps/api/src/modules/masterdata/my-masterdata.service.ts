import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  fileUrl,
  normalizeCompanyName,
  type LookupItem,
  type MembershipStatusValue,
  type MyCompany,
  type MyMembership,
} from '@rnp/shared';
import {
  ApiError,
  AuditService,
  FilesService,
  pageArgs,
  PRISMA,
  UsersService,
  type Db,
  type PageQueryDto,
  type Paginated,
  type RequestMeta,
} from '../../core/index.js';
import { MasterDataService } from './masterdata.service.js';

export interface AddMyCompanyInput {
  companyId?: string;
  name?: string;
  designation?: string;
  isPrimary?: boolean;
}

export interface RequestMembershipInput {
  groupId: string;
  chapterId?: string;
  /** A chapter that is not listed yet: its name and city. Created with the membership. */
  chapterName?: string;
  cityId?: string;
  memberNumber?: string;
  joinYear?: number;
}

const membershipSelect = {
  id: true,
  status: true,
  memberNumber: true,
  joinYear: true,
  createdAt: true,
  group: { select: { id: true, name: true, logoFileId: true } },
  chapter: {
    select: { id: true, name: true, groupCity: { select: { city: { select: { name: true } } } } },
  },
} as const;

/** Most categories one member can list. */
export const MAX_CATEGORIES_PER_MEMBER = 10;

type MembershipRow = {
  id: string;
  status: MembershipStatusValue;
  memberNumber: string | null;
  joinYear: number | null;
  createdAt: Date;
  group: { id: string; name: string; logoFileId: string | null };
  chapter: { id: string; name: string; groupCity: { city: { name: string } } } | null;
};

function toMyMembership(row: MembershipRow): MyMembership {
  return {
    id: row.id,
    groupId: row.group.id,
    groupName: row.group.name,
    groupLogoUrl: fileUrl(row.group.logoFileId),
    cityName: row.chapter?.groupCity.city.name ?? null,
    chapterId: row.chapter?.id ?? null,
    chapterName: row.chapter?.name ?? null,
    memberNumber: row.memberNumber,
    joinYear: row.joinYear,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}

/** A membership waiting for an admin, with who asked for it. */
export interface MembershipForReview extends MyMembership {
  userId: string;
  memberName: string | null;
  memberEmail: string | null;
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'P2002';
}

/** The signed-in user's own companies and business group memberships. */
@Injectable()
export class MyMasterDataService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly masterData: MasterDataService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly users: UsersService,
  ) {}

  async companies(userId: string): Promise<MyCompany[]> {
    const rows = await this.db.userCompany.findMany({
      where: { userId },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        designation: true,
        isPrimary: true,
        logoFileId: true,
        company: { select: { id: true, name: true, isVerified: true } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      companyId: row.company.id,
      name: row.company.name,
      isVerified: row.company.isVerified,
      designation: row.designation,
      isPrimary: row.isPrimary,
      logoUrl: fileUrl(row.logoFileId),
    }));
  }

  /** Sets or (with null) removes the logo of one of the member's own companies. */
  async setCompanyLogo(userId: string, id: string, fileId: string | null): Promise<MyCompany[]> {
    const row = await this.db.userCompany.findFirst({
      where: { id, userId },
      select: { logoFileId: true },
    });
    if (!row) {
      await this.files.remove(fileId);
      throw new ApiError(HttpStatus.NOT_FOUND, 'COMPANY_LINK_NOT_FOUND', 'Company not found');
    }
    await this.db.userCompany.update({ where: { id }, data: { logoFileId: fileId } });
    await this.files.remove(row.logoFileId);
    return this.companies(userId);
  }

  async categories(userId: string): Promise<LookupItem[]> {
    const rows = await this.db.userCategory.findMany({
      where: { userId, category: { deletedAt: null } },
      orderBy: { category: { name: 'asc' } },
      select: { category: { select: { id: true, name: true } } },
    });
    return rows.map((row) => row.category);
  }

  /** Replaces the business categories the member works with. */
  async setCategories(userId: string, categoryIds: string[]): Promise<LookupItem[]> {
    const ids = [...new Set(categoryIds)];
    if (ids.length > MAX_CATEGORIES_PER_MEMBER) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'TOO_MANY_CATEGORIES',
        `Choose up to ${MAX_CATEGORIES_PER_MEMBER} categories`,
      );
    }
    const known = await this.db.businessCategory.count({ where: { id: { in: ids } } });
    if (known !== ids.length) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'CATEGORY_NOT_FOUND', 'Unknown category');
    }
    await this.db.$transaction([
      this.db.userCategory.deleteMany({ where: { userId, categoryId: { notIn: ids } } }),
      this.db.userCategory.createMany({
        data: ids.map((categoryId) => ({ userId, categoryId })),
        skipDuplicates: true,
      }),
    ]);
    return this.categories(userId);
  }

  /**
   * Links a company to the user. A name that matches no existing company or alias creates an
   * unverified company that admins can later verify or merge.
   */
  async addCompany(
    userId: string,
    input: AddMyCompanyInput,
    meta: RequestMeta,
  ): Promise<MyCompany[]> {
    if (Boolean(input.companyId) === Boolean(input.name)) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'COMPANY_CHOICE_REQUIRED',
        'Choose a company from the list or type its name',
      );
    }
    const companyId = input.companyId
      ? await this.existingCompany(input.companyId)
      : await this.companyByName(input.name!, userId, meta);

    const existing = await this.db.userCompany.findFirst({
      where: { userId, companyId, deletedAt: undefined },
      select: { id: true },
    });
    const others = await this.db.userCompany.count({
      where: { userId, companyId: { not: companyId } },
    });
    const makePrimary = input.isPrimary ?? others === 0;

    await this.db.$transaction(async (tx) => {
      if (makePrimary) {
        await tx.userCompany.updateMany({ where: { userId }, data: { isPrimary: false } });
      }
      if (existing) {
        await tx.userCompany.update({
          where: { id: existing.id },
          data: {
            deletedAt: null,
            designation: input.designation ?? null,
            isPrimary: makePrimary,
          },
        });
      } else {
        await tx.userCompany.create({
          data: {
            userId,
            companyId,
            designation: input.designation ?? null,
            isPrimary: makePrimary,
          },
        });
      }
    });
    return this.companies(userId);
  }

  async updateCompany(
    userId: string,
    id: string,
    input: { designation?: string | null; isPrimary?: boolean },
  ): Promise<MyCompany[]> {
    const row = await this.db.userCompany.findFirst({
      where: { id, userId },
      select: { id: true },
    });
    if (!row)
      throw new ApiError(HttpStatus.NOT_FOUND, 'COMPANY_LINK_NOT_FOUND', 'Company not found');
    await this.db.$transaction(async (tx) => {
      if (input.isPrimary) {
        await tx.userCompany.updateMany({ where: { userId }, data: { isPrimary: false } });
      }
      await tx.userCompany.update({
        where: { id },
        data: {
          ...(input.designation !== undefined ? { designation: input.designation } : {}),
          ...(input.isPrimary !== undefined ? { isPrimary: input.isPrimary } : {}),
        },
      });
    });
    return this.companies(userId);
  }

  async removeCompany(userId: string, id: string): Promise<MyCompany[]> {
    const result = await this.db.userCompany.deleteMany({ where: { id, userId } });
    if (result.count === 0) {
      throw new ApiError(HttpStatus.NOT_FOUND, 'COMPANY_LINK_NOT_FOUND', 'Company not found');
    }
    return this.companies(userId);
  }

  async memberships(userId: string): Promise<MyMembership[]> {
    const rows = (await this.db.membership.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: membershipSelect,
    })) as MembershipRow[];
    return rows.map(toMyMembership);
  }

  /** Requests a membership badge. It shows as verified only after an admin confirms it. */
  async requestMembership(userId: string, input: RequestMembershipInput): Promise<MyMembership[]> {
    const group = await this.db.businessGroup.findUnique({
      where: { id: input.groupId },
      select: { id: true },
    });
    if (!group) throw new ApiError(HttpStatus.BAD_REQUEST, 'GROUP_NOT_FOUND', 'Unknown group');
    let chapterId = input.chapterId;
    if (!chapterId && input.chapterName) {
      if (!input.cityId) {
        throw new ApiError(
          HttpStatus.BAD_REQUEST,
          'CITY_REQUIRED',
          'Choose the city of the new chapter',
        );
      }
      chapterId = await this.masterData.findOrCreateChapter(
        input.groupId,
        input.cityId,
        input.chapterName,
      );
    } else if (chapterId) {
      const chapter = await this.db.groupChapter.findFirst({
        where: { id: chapterId, groupCity: { groupId: input.groupId } },
        select: { id: true },
      });
      if (!chapter) {
        throw new ApiError(
          HttpStatus.BAD_REQUEST,
          'CHAPTER_NOT_FOUND',
          'Unknown chapter for this group',
        );
      }
    }
    try {
      await this.db.membership.create({
        data: {
          userId,
          groupId: input.groupId,
          chapterId: chapterId ?? null,
          memberNumber: input.memberNumber ?? null,
          joinYear: input.joinYear ?? null,
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiError(
          HttpStatus.CONFLICT,
          'MEMBERSHIP_EXISTS',
          'You already added this membership',
        );
      }
      throw error;
    }
    return this.memberships(userId);
  }

  async removeMembership(userId: string, id: string): Promise<MyMembership[]> {
    const result = await this.db.membership.deleteMany({ where: { id, userId } });
    if (result.count === 0) {
      throw new ApiError(HttpStatus.NOT_FOUND, 'MEMBERSHIP_NOT_FOUND', 'Membership not found');
    }
    return this.memberships(userId);
  }

  async listForReview(query: PageQueryDto & { status?: MembershipStatusValue }) {
    const where = { status: query.status ?? 'PENDING' } as const;
    const [rows, total] = await Promise.all([
      this.db.membership.findMany({
        where,
        orderBy: { createdAt: 'asc' },
        ...pageArgs(query),
        select: { ...membershipSelect, userId: true },
      }),
      this.db.membership.count({ where }),
    ]);
    const typed = rows as Array<MembershipRow & { userId: string }>;
    const profiles = await this.users.profiles(typed.map((row) => row.userId));
    const emails = new Map(
      await Promise.all(
        typed.map(async (row) => [row.userId, await this.users.emailOf(row.userId)] as const),
      ),
    );
    const result: Paginated<MembershipForReview> = {
      items: typed.map((row) => ({
        ...toMyMembership(row),
        userId: row.userId,
        memberName: profiles.get(row.userId)?.fullName ?? null,
        memberEmail: emails.get(row.userId) ?? null,
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
    return result;
  }

  async review(
    id: string,
    status: 'VERIFIED' | 'REJECTED',
    reason: string | null,
    actorUserId: string,
    meta: RequestMeta,
  ): Promise<MyMembership> {
    const row = await this.db.membership.findUnique({
      where: { id },
      select: { id: true, userId: true },
    });
    if (!row)
      throw new ApiError(HttpStatus.NOT_FOUND, 'MEMBERSHIP_NOT_FOUND', 'Membership not found');
    const updated = await this.db.$transaction(async (tx) => {
      const membership = await tx.membership.update({
        where: { id },
        data: {
          status,
          verifiedAt: status === 'VERIFIED' ? new Date() : null,
          verifiedById: status === 'VERIFIED' ? actorUserId : null,
        },
        select: membershipSelect,
      });
      await this.audit.record(
        {
          actorUserId,
          action:
            status === 'VERIFIED'
              ? 'masterdata.membership_verified'
              : 'masterdata.membership_rejected',
          entityType: 'membership',
          entityId: id,
          metadata: { userId: row.userId, reason },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
        tx,
      );
      return membership as MembershipRow;
    });
    return toMyMembership(updated);
  }

  /** Personal data export for this module. */
  async exportFor(userId: string) {
    return {
      companies: await this.companies(userId),
      memberships: await this.memberships(userId),
      categories: await this.categories(userId),
    };
  }

  /** Erasure: memberships and company links are deleted; the shared company list is kept. */
  async eraseFor(userId: string): Promise<void> {
    const logos = await this.db.userCompany.findMany({
      where: { userId, logoFileId: { not: null } },
      select: { logoFileId: true },
    });
    await this.db.$transaction([
      this.db.userCategory.deleteMany({ where: { userId } }),
      this.db.membership.updateMany({
        where: { verifiedById: userId },
        data: { verifiedById: null },
      }),
      this.db.membership.deleteMany({ where: { userId } }),
      this.db.userCompany.deleteMany({ where: { userId } }),
    ]);
    for (const logo of logos) await this.files.remove(logo.logoFileId);
  }

  private async existingCompany(companyId: string): Promise<string> {
    const company = await this.db.company.findUnique({
      where: { id: companyId },
      select: { id: true, mergedIntoId: true },
    });
    if (!company)
      throw new ApiError(HttpStatus.BAD_REQUEST, 'COMPANY_NOT_FOUND', 'Unknown company');
    return company.mergedIntoId ?? company.id;
  }

  private async companyByName(name: string, userId: string, meta: RequestMeta): Promise<string> {
    const normalized = normalizeCompanyName(name);
    if (!normalized) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'NAME_INVALID',
        'The name has no letters or digits',
      );
    }
    const alias = await this.db.companyAlias.findFirst({
      where: { normalized, deletedAt: undefined },
      select: { companyId: true },
    });
    if (alias) return this.existingCompany(alias.companyId);
    const created = await this.masterData.createCompany({ name }, userId, meta);
    return created.id;
  }
}
