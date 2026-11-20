import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { slugify, type CompanyAdminView, type LookupKind } from '@rnp/shared';
import {
  ApiError,
  AuditService,
  pageArgs,
  PRISMA,
  type Db,
  type PageQueryDto,
  type Paginated,
  type RequestMeta,
} from '../../core/index.js';
import { MasterDataReaderService } from './masterdata.reader.js';
import { MasterDataService } from './masterdata.service.js';

export interface CompanyUpdate {
  name?: string;
  industryId?: string | null;
  cityId?: string | null;
  website?: string | null;
  isVerified?: boolean;
}

export interface LookupInput {
  name: string;
  /** Seniority levels: higher is more senior. */
  rank?: number;
  /** Cities. */
  state?: string;
}

const companySelect = {
  id: true,
  name: true,
  isVerified: true,
  website: true,
  createdAt: true,
  industry: { select: { id: true, name: true } },
  city: { select: { id: true, name: true, state: true, country: true } },
  mergedInto: { select: { id: true, name: true } },
  aliases: {
    where: { deletedAt: null },
    orderBy: { createdAt: 'asc' as const },
    select: { id: true, alias: true },
  },
  _count: { select: { userCompanies: true } },
} as const;

type CompanyRow = {
  id: string;
  name: string;
  isVerified: boolean;
  website: string | null;
  createdAt: Date;
  industry: { id: string; name: string } | null;
  city: { id: string; name: string; state: string; country: string } | null;
  mergedInto: { id: string; name: string } | null;
  aliases: Array<{ id: string; alias: string }>;
  _count: { userCompanies: number };
};

function toView(row: CompanyRow): CompanyAdminView {
  return {
    id: row.id,
    name: row.name,
    isVerified: row.isVerified,
    industry: row.industry,
    city: row.city,
    website: row.website,
    aliases: row.aliases,
    members: row._count.userCompanies,
    mergedInto: row.mergedInto,
    createdAt: row.createdAt.toISOString(),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'P2002';
}

/**
 * Admin management of the company master list (edit, verify, aliases, merge duplicates) and
 * of the lookup lists. Removing a lookup entry hides it from new choices; rows that use it
 * keep it.
 */
@Injectable()
export class CompanyAdminService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly masterData: MasterDataService,
    private readonly reader: MasterDataReaderService,
    private readonly audit: AuditService,
  ) {}

  async list(
    query: PageQueryDto & { q?: string; unverified?: boolean },
  ): Promise<Paginated<CompanyAdminView>> {
    const term = query.q?.trim();
    const ids = term ? (await this.masterData.searchCompanies(term, 50)).map((c) => c.id) : null;
    const where = {
      mergedIntoId: null,
      ...(ids ? { id: { in: ids } } : {}),
      ...(query.unverified ? { isVerified: false } : {}),
    };
    const [rows, total] = await Promise.all([
      this.db.company.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...pageArgs(query),
        select: companySelect,
      }),
      this.db.company.count({ where }),
    ]);
    return {
      items: (rows as CompanyRow[]).map(toView),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async get(id: string): Promise<CompanyAdminView> {
    const row = await this.db.company.findUnique({ where: { id }, select: companySelect });
    if (!row) throw new ApiError(HttpStatus.NOT_FOUND, 'COMPANY_NOT_FOUND', 'Company not found');
    return toView(row as CompanyRow);
  }

  async update(
    id: string,
    input: CompanyUpdate,
    actorUserId: string,
    meta: RequestMeta,
  ): Promise<CompanyAdminView> {
    const before = await this.get(id);
    try {
      await this.db.company.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.industryId !== undefined ? { industryId: input.industryId } : {}),
          ...(input.cityId !== undefined ? { cityId: input.cityId } : {}),
          ...(input.website !== undefined ? { website: input.website } : {}),
          ...(input.isVerified !== undefined ? { isVerified: input.isVerified } : {}),
        },
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2003') {
        throw new ApiError(
          HttpStatus.BAD_REQUEST,
          'REFERENCE_NOT_FOUND',
          'Unknown industry or city',
        );
      }
      throw error;
    }
    // A new name is also a spelling members search for.
    if (input.name && input.name !== before.name) {
      await this.masterData.addAlias(id, input.name, actorUserId, meta).catch((error: unknown) => {
        if ((error as { code?: string }).code !== 'ALIAS_TAKEN') throw error;
      });
    }
    await this.record(actorUserId, 'masterdata.company_updated', 'company', id, { ...input }, meta);
    return this.get(id);
  }

  async removeAlias(
    companyId: string,
    aliasId: string,
    actorUserId: string,
    meta: RequestMeta,
  ): Promise<CompanyAdminView> {
    const company = await this.get(companyId);
    const alias = company.aliases.find((a) => a.id === aliasId);
    if (!alias) throw new ApiError(HttpStatus.NOT_FOUND, 'ALIAS_NOT_FOUND', 'Alias not found');
    if (company.aliases.length === 1) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'LAST_ALIAS',
        'A company needs at least one spelling. Add another one first.',
      );
    }
    // Deleted for real so the spelling can be given to another company.
    await this.db.companyAlias.deleteMany({ where: { id: aliasId } });
    await this.record(
      actorUserId,
      'masterdata.alias_removed',
      'company',
      companyId,
      { alias: alias.alias },
      meta,
    );
    return this.get(companyId);
  }

  /**
   * Merges a duplicate into the surviving company: its spellings and member links move over,
   * and it is hidden from search. Connections and asks keep pointing at the duplicate; matching
   * follows the merge, so they keep working.
   */
  async merge(
    duplicateId: string,
    intoId: string,
    actorUserId: string,
    meta: RequestMeta,
  ): Promise<CompanyAdminView> {
    if (duplicateId === intoId) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'MERGE_SELF', 'Choose a different company');
    }
    const [duplicate, target] = await Promise.all([this.get(duplicateId), this.get(intoId)]);
    if (duplicate.mergedInto) {
      throw new ApiError(HttpStatus.CONFLICT, 'ALREADY_MERGED', 'This company was already merged');
    }
    if (target.mergedInto) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'TARGET_MERGED',
        `Merge into ${target.mergedInto.name} instead`,
      );
    }
    await this.db.$transaction(async (tx) => {
      await tx.companyAlias.updateMany({
        where: { companyId: duplicateId },
        data: { companyId: intoId },
      });
      // Members linked to both keep one link (the surviving company's).
      const links = await tx.userCompany.findMany({
        where: { companyId: duplicateId, deletedAt: undefined },
        select: { id: true, userId: true },
      });
      const already = new Set(
        (
          await tx.userCompany.findMany({
            where: { companyId: intoId, userId: { in: links.map((l) => l.userId) } },
            select: { userId: true },
          })
        ).map((row) => row.userId),
      );
      for (const link of links) {
        if (already.has(link.userId)) {
          await tx.userCompany.deleteMany({ where: { id: link.id } });
        } else {
          await tx.userCompany.update({ where: { id: link.id }, data: { companyId: intoId } });
        }
      }
      await tx.company.update({
        where: { id: duplicateId },
        data: { mergedIntoId: intoId, isVerified: false },
      });
      await this.audit.record(
        {
          actorUserId,
          action: 'masterdata.company_merged',
          entityType: 'company',
          entityId: duplicateId,
          metadata: { into: intoId, name: duplicate.name, intoName: target.name },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
        tx,
      );
    });
    return this.get(intoId);
  }

  async createLookup(kind: LookupKind, input: LookupInput, actorUserId: string, meta: RequestMeta) {
    const name = input.name.trim();
    try {
      const row = await this.lookupCreate(kind, name, input);
      this.reader.invalidateLookups();
      await this.record(actorUserId, 'masterdata.lookup_created', kind, row.id, { name }, meta);
      return row;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiError(HttpStatus.CONFLICT, 'LOOKUP_EXISTS', `"${name}" is already listed`);
      }
      throw error;
    }
  }

  async renameLookup(
    kind: LookupKind,
    id: string,
    input: { name: string },
    actorUserId: string,
    meta: RequestMeta,
  ) {
    const name = input.name.trim();
    const data = kind === 'categories' ? { name, slug: slugify(name) } : { name };
    try {
      const count = await this.lookupUpdate(kind, id, data);
      if (count === 0) throw new ApiError(HttpStatus.NOT_FOUND, 'LOOKUP_NOT_FOUND', 'Not found');
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiError(HttpStatus.CONFLICT, 'LOOKUP_EXISTS', `"${name}" is already listed`);
      }
      throw error;
    }
    this.reader.invalidateLookups();
    await this.record(actorUserId, 'masterdata.lookup_renamed', kind, id, { name }, meta);
    return { id, name };
  }

  async removeLookup(kind: LookupKind, id: string, actorUserId: string, meta: RequestMeta) {
    const count = await this.lookupUpdate(kind, id, { deletedAt: new Date() });
    if (count === 0) throw new ApiError(HttpStatus.NOT_FOUND, 'LOOKUP_NOT_FOUND', 'Not found');
    this.reader.invalidateLookups();
    await this.record(actorUserId, 'masterdata.lookup_removed', kind, id, {}, meta);
  }

  private lookupCreate(kind: LookupKind, name: string, input: LookupInput) {
    const select = { id: true, name: true } as const;
    switch (kind) {
      case 'industries':
        return this.db.industry.create({ data: { name }, select });
      case 'departments':
        return this.db.department.create({ data: { name }, select });
      case 'seniority-levels':
        if (input.rank === undefined) {
          throw new ApiError(HttpStatus.BAD_REQUEST, 'RANK_REQUIRED', 'Give the level a rank');
        }
        return this.db.seniorityLevel.create({ data: { name, rank: input.rank }, select });
      case 'cities':
        if (!input.state) {
          throw new ApiError(
            HttpStatus.BAD_REQUEST,
            'STATE_REQUIRED',
            'Give the state of the city',
          );
        }
        return this.db.city.create({ data: { name, state: input.state }, select });
      case 'categories':
        return this.db.businessCategory.create({ data: { name, slug: slugify(name) }, select });
    }
  }

  private async lookupUpdate(
    kind: LookupKind,
    id: string,
    data: { name?: string; slug?: string; deletedAt?: Date },
  ): Promise<number> {
    const where = { id };
    switch (kind) {
      case 'industries':
        return (await this.db.industry.updateMany({ where, data })).count;
      case 'departments':
        return (await this.db.department.updateMany({ where, data })).count;
      case 'seniority-levels':
        return (await this.db.seniorityLevel.updateMany({ where, data })).count;
      case 'cities':
        return (await this.db.city.updateMany({ where, data })).count;
      case 'categories':
        return (await this.db.businessCategory.updateMany({ where, data })).count;
    }
  }

  private record(
    actorUserId: string,
    action: string,
    entityType: string,
    entityId: string,
    metadata: Record<string, unknown>,
    meta: RequestMeta,
  ) {
    return this.audit.record({
      actorUserId,
      action,
      entityType,
      entityId,
      metadata,
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    });
  }
}
