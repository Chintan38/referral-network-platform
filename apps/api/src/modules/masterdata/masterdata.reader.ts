import { Inject, Injectable } from '@nestjs/common';
import {
  fileUrl,
  type CompanySummary,
  type GroupBadge,
  type LookupItem,
  type MasterLookups,
  type PersonCompany,
} from '@rnp/shared';
import type {
  CompanyRef,
  GroupOverview,
  MasterDataReader,
  MembershipRef,
} from '../../contracts/index.js';
import { PRISMA, type Db } from '../../core/index.js';
import { MasterDataService } from './masterdata.service.js';

const LOOKUPS_TTL_MS = 30_000;
/** Merge chains longer than this are treated as broken data. */
const MAX_MERGE_DEPTH = 10;

const companyRefSelect = {
  id: true,
  name: true,
  slug: true,
  isVerified: true,
  mergedIntoId: true,
} as const;

/** Implements the MASTER_DATA contract for other modules. */
@Injectable()
export class MasterDataReaderService implements MasterDataReader {
  private lookupsCache: { value: MasterLookups; loadedAt: number } | null = null;

  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly masterData: MasterDataService,
  ) {}

  async lookups(): Promise<MasterLookups> {
    if (this.lookupsCache && Date.now() - this.lookupsCache.loadedAt < LOOKUPS_TTL_MS) {
      return this.lookupsCache.value;
    }
    const value = await this.masterData.lookups();
    this.lookupsCache = { value, loadedAt: Date.now() };
    return value;
  }

  invalidateLookups(): void {
    this.lookupsCache = null;
  }

  searchCompanies(query: string, limit = 10): Promise<CompanySummary[]> {
    return this.masterData.searchCompanies(query, limit);
  }

  async resolveCompany(companyId: string): Promise<CompanyRef | null> {
    let id: string | null = companyId;
    for (let depth = 0; id && depth < MAX_MERGE_DEPTH; depth += 1) {
      const company: {
        id: string;
        name: string;
        slug: string;
        isVerified: boolean;
        mergedIntoId: string | null;
      } | null = await this.db.company.findUnique({ where: { id }, select: companyRefSelect });
      if (!company) return null;
      if (!company.mergedIntoId) {
        return {
          id: company.id,
          name: company.name,
          slug: company.slug,
          isVerified: company.isVerified,
        };
      }
      id = company.mergedIntoId;
    }
    return null;
  }

  async companyFamily(companyId: string): Promise<string[]> {
    const family = new Set([companyId]);
    let frontier = [companyId];
    for (let depth = 0; frontier.length > 0 && depth < MAX_MERGE_DEPTH; depth += 1) {
      const merged = await this.db.company.findMany({
        where: { mergedIntoId: { in: frontier }, deletedAt: undefined },
        select: { id: true },
      });
      frontier = merged.map((c) => c.id).filter((id) => !family.has(id));
      for (const id of frontier) family.add(id);
    }
    return [...family];
  }

  async companies(companyIds: string[]): Promise<Map<string, CompanyRef>> {
    const ids = [...new Set(companyIds)];
    const result = new Map<string, CompanyRef>();
    if (ids.length === 0) return result;
    const rows = await this.db.company.findMany({
      where: { id: { in: ids }, deletedAt: undefined },
      select: { ...companyRefSelect, deletedAt: true },
    });
    for (const row of rows) {
      if (row.mergedIntoId) {
        const live = await this.resolveCompany(row.mergedIntoId);
        if (live) result.set(row.id, live);
      } else if (!row.deletedAt) {
        result.set(row.id, {
          id: row.id,
          name: row.name,
          slug: row.slug,
          isVerified: row.isVerified,
        });
      }
    }
    return result;
  }

  async primaryCompanies(userIds: string[]): Promise<Map<string, CompanyRef>> {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return new Map();
    const rows = await this.db.userCompany.findMany({
      where: { userId: { in: ids } },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
      select: { userId: true, companyId: true },
    });
    const firstByUser = new Map<string, string>();
    for (const row of rows)
      if (!firstByUser.has(row.userId)) firstByUser.set(row.userId, row.companyId);
    const companies = await this.companies([...firstByUser.values()]);
    const result = new Map<string, CompanyRef>();
    for (const [userId, companyId] of firstByUser) {
      const company = companies.get(companyId);
      if (company) result.set(userId, company);
    }
    return result;
  }

  async badges(userIds: string[]): Promise<Map<string, GroupBadge[]>> {
    const ids = [...new Set(userIds)];
    const result = new Map<string, GroupBadge[]>();
    if (ids.length === 0) return result;
    const rows = await this.db.membership.findMany({
      where: { userId: { in: ids }, status: { in: ['PENDING', 'VERIFIED'] } },
      orderBy: [{ status: 'desc' }, { createdAt: 'asc' }],
      select: {
        userId: true,
        status: true,
        group: { select: { id: true, name: true, logoFileId: true } },
        chapter: {
          select: { name: true, groupCity: { select: { city: { select: { name: true } } } } },
        },
      },
    });
    for (const row of rows) {
      const list = result.get(row.userId) ?? [];
      list.push({
        groupId: row.group.id,
        groupName: row.group.name,
        logoUrl: row.status === 'VERIFIED' ? fileUrl(row.group.logoFileId) : null,
        cityName: row.chapter?.groupCity.city.name ?? null,
        chapterName: row.chapter?.name ?? null,
        verified: row.status === 'VERIFIED',
      });
      result.set(row.userId, list);
    }
    return result;
  }

  async categoriesOf(userIds: string[]): Promise<Map<string, LookupItem[]>> {
    const ids = [...new Set(userIds)];
    const result = new Map<string, LookupItem[]>();
    if (ids.length === 0) return result;
    const rows = await this.db.userCategory.findMany({
      where: { userId: { in: ids }, category: { deletedAt: null } },
      orderBy: { category: { name: 'asc' } },
      select: { userId: true, category: { select: { id: true, name: true } } },
    });
    for (const row of rows) {
      const list = result.get(row.userId) ?? [];
      list.push(row.category);
      result.set(row.userId, list);
    }
    return result;
  }

  async membersOfCompanies(companyIds: string[], limit: number): Promise<string[]> {
    if (companyIds.length === 0) return [];
    const families = await Promise.all(companyIds.map((id) => this.companyFamily(id)));
    const rows = await this.db.userCompany.findMany({
      where: { companyId: { in: [...new Set(families.flat())] } },
      distinct: ['userId'],
      take: limit,
      select: { userId: true },
    });
    return rows.map((row) => row.userId);
  }

  async membersInCategory(categoryId: string, limit: number): Promise<string[]> {
    const rows = await this.db.userCategory.findMany({
      where: { categoryId },
      orderBy: { createdAt: 'asc' },
      take: limit,
      select: { userId: true },
    });
    return rows.map((row) => row.userId);
  }

  async businessProfiles(userIds: string[]): Promise<Map<string, PersonCompany[]>> {
    const ids = [...new Set(userIds)];
    const result = new Map<string, PersonCompany[]>();
    if (ids.length === 0) return result;
    const rows = await this.db.userCompany.findMany({
      where: { userId: { in: ids } },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
      select: {
        userId: true,
        companyId: true,
        designation: true,
        isPrimary: true,
        logoFileId: true,
      },
    });
    const companies = await this.companies(rows.map((row) => row.companyId));
    for (const row of rows) {
      const company = companies.get(row.companyId);
      if (!company) continue;
      const list = result.get(row.userId) ?? [];
      list.push({
        name: company.name,
        designation: row.designation,
        logoUrl: fileUrl(row.logoFileId),
        isPrimary: row.isPrimary,
      });
      result.set(row.userId, list);
    }
    return result;
  }

  async verifiedMembersOf(
    groupId: string,
    scope: { cityId?: string; chapterId?: string } = {},
  ): Promise<string[]> {
    const rows = await this.db.membership.findMany({
      where: {
        groupId,
        status: 'VERIFIED',
        ...(scope.chapterId ? { chapterId: scope.chapterId } : {}),
        ...(scope.cityId ? { chapter: { groupCity: { cityId: scope.cityId } } } : {}),
      },
      distinct: ['userId'],
      select: { userId: true },
    });
    return rows.map((row) => row.userId);
  }

  async groupOverview(groupId: string): Promise<GroupOverview | null> {
    const group = (await this.masterData.groups()).find((g) => g.id === groupId);
    if (!group) return null;
    const [byChapter, members] = await Promise.all([
      this.db.membership.groupBy({
        by: ['chapterId'],
        where: { groupId, status: 'VERIFIED', chapterId: { not: null } },
        _count: { _all: true },
      }),
      this.db.membership.findMany({
        where: { groupId, status: 'VERIFIED' },
        distinct: ['userId'],
        select: { userId: true },
      }),
    ]);
    return {
      group,
      verifiedMembers: members.length,
      chapterMembers: new Map(byChapter.map((row) => [row.chapterId!, row._count._all])),
    };
  }

  async membershipsOf(userId: string): Promise<MembershipRef[]> {
    const rows = await this.db.membership.findMany({
      where: { userId },
      select: {
        groupId: true,
        chapterId: true,
        status: true,
        chapter: { select: { name: true, groupCity: { select: { cityId: true } } } },
      },
    });
    return rows.map((row) => ({
      groupId: row.groupId,
      chapterId: row.chapterId,
      cityId: row.chapter?.groupCity.cityId ?? null,
      chapterName: row.chapter?.name ?? null,
      status: row.status,
    }));
  }

  async membersInIndustry(industryId: string, limit: number): Promise<string[]> {
    const rows = await this.db.userCompany.findMany({
      where: { company: { industryId } },
      distinct: ['userId'],
      take: limit,
      select: { userId: true },
    });
    return rows.map((row) => row.userId);
  }
}
