import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  fileUrl,
  normalizeCompanyName,
  slugify,
  type BusinessGroupView,
  type CompanySummary,
  type MasterLookups,
} from '@rnp/shared';
import {
  ApiError,
  AuditService,
  FilesService,
  PRISMA,
  type Db,
  type DbOrTx,
  type RequestMeta,
} from '../../core/index.js';
import { REFERENCE_DATA, STARTER_COMPANIES } from './reference-data.js';

export interface CreateCompanyInput {
  name: string;
  aliases?: string[];
  industryId?: string;
  cityId?: string;
  website?: string;
}

interface CompanySearchRow {
  id: string;
  name: string;
  slug: string;
  isVerified: boolean;
  industryId: string | null;
  industryName: string | null;
  cityId: string | null;
  cityName: string | null;
  cityState: string | null;
  cityCountry: string | null;
  matchedAlias: string;
  score: number;
}

/**
 * Master lists that every other module references by ID. Company spellings are stored as
 * aliases with a normalized form (see normalizeCompanyName) and matched with pg_trgm.
 */
@Injectable()
export class MasterDataService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly files: FilesService,
  ) {}

  async lookups(): Promise<MasterLookups> {
    const [industries, departments, seniorityLevels, cities, businessCategories] =
      await Promise.all([
        this.db.industry.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
        this.db.department.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
        this.db.seniorityLevel.findMany({
          select: { id: true, name: true, rank: true },
          orderBy: { rank: 'asc' },
        }),
        this.db.city.findMany({
          select: { id: true, name: true, state: true, country: true },
          orderBy: [{ name: 'asc' }, { state: 'asc' }],
        }),
        this.db.businessCategory.findMany({
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        }),
      ]);
    return { industries, departments, seniorityLevels, cities, businessCategories };
  }

  /**
   * Companies whose name or alias resembles the query. Uses trigram similarity for typos
   * ("larsen tubro") and word similarity for partial input while typing ("larsen").
   * Merged and deleted companies are never returned.
   */
  async searchCompanies(query: string, limit = 10): Promise<CompanySummary[]> {
    const q = normalizeCompanyName(query);
    if (q.length < 2) return [];
    const rows = await this.db.$queryRaw<CompanySearchRow[]>`
      SELECT * FROM (
        SELECT DISTINCT ON (c.id)
          c.id, c.name, c.slug, c.is_verified AS "isVerified",
          i.id AS "industryId", i.name AS "industryName",
          ci.id AS "cityId", ci.name AS "cityName", ci.state AS "cityState",
          ci.country AS "cityCountry",
          a.alias AS "matchedAlias",
          GREATEST(similarity(a.normalized, ${q}), word_similarity(${q}, a.normalized))::float8
            AS score
        FROM company_aliases a
        JOIN companies c ON c.id = a.company_id
        LEFT JOIN industries i ON i.id = c.industry_id AND i.deleted_at IS NULL
        LEFT JOIN cities ci ON ci.id = c.city_id AND ci.deleted_at IS NULL
        WHERE a.deleted_at IS NULL
          AND c.deleted_at IS NULL
          AND c.merged_into_id IS NULL
          AND (a.normalized % ${q} OR ${q} <% a.normalized)
        ORDER BY c.id, score DESC
      ) matches
      ORDER BY score DESC, name ASC
      LIMIT ${limit}`;
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      isVerified: row.isVerified,
      industry: row.industryId ? { id: row.industryId, name: row.industryName ?? '' } : null,
      city: row.cityId
        ? {
            id: row.cityId,
            name: row.cityName ?? '',
            state: row.cityState ?? '',
            country: row.cityCountry ?? '',
          }
        : null,
      matchedAlias: row.matchedAlias,
      score: Math.round(row.score * 1000) / 1000,
    }));
  }

  async groups(): Promise<BusinessGroupView[]> {
    const groups = await this.db.businessGroup.findMany({
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        slug: true,
        website: true,
        logoFileId: true,
        cities: {
          where: { deletedAt: null, city: { deletedAt: null } },
          orderBy: { city: { name: 'asc' } },
          select: {
            id: true,
            city: { select: { id: true, name: true, state: true, country: true } },
            chapters: {
              where: { deletedAt: null },
              orderBy: { name: 'asc' },
              select: { id: true, name: true },
            },
          },
        },
      },
    });
    return groups.map(({ logoFileId, ...group }) => ({ ...group, logoUrl: fileUrl(logoFileId) }));
  }

  /** Admin: adds a business group that is not in the list yet. */
  async createGroup(
    input: { name: string; website?: string },
    actorUserId: string,
    meta: RequestMeta,
  ): Promise<BusinessGroupView> {
    const slug = slugify(input.name);
    if (!slug) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'NAME_INVALID',
        'The name has no letters or digits',
      );
    }
    const existing = await this.db.businessGroup.findFirst({
      where: { OR: [{ name: { equals: input.name, mode: 'insensitive' } }, { slug }] },
      select: { id: true },
    });
    if (existing) {
      throw new ApiError(HttpStatus.CONFLICT, 'GROUP_EXISTS', 'This group is already in the list');
    }
    const group = await this.db.$transaction(async (tx) => {
      const row = await tx.businessGroup.create({
        data: { name: input.name, slug, website: input.website ?? null },
        select: { id: true },
      });
      await this.audit.record(
        {
          actorUserId,
          action: 'masterdata.group_created',
          entityType: 'business_group',
          entityId: row.id,
          metadata: { name: input.name },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
        tx,
      );
      return row;
    });
    return this.group(group.id);
  }

  /** Admin: sets or (with null) removes the group logo shown on verified badges. */
  async setGroupLogo(groupId: string, fileId: string | null): Promise<BusinessGroupView> {
    const group = await this.db.businessGroup.findUnique({
      where: { id: groupId },
      select: { logoFileId: true },
    });
    if (!group) {
      await this.files.remove(fileId);
      throw new ApiError(HttpStatus.NOT_FOUND, 'GROUP_NOT_FOUND', 'Group not found');
    }
    await this.db.businessGroup.update({ where: { id: groupId }, data: { logoFileId: fileId } });
    await this.files.remove(group.logoFileId);
    return this.group(groupId);
  }

  /**
   * The chapter of a group in a city, created when it is not listed yet. Members add their own
   * chapter this way; the membership itself is still verified by an admin.
   */
  async findOrCreateChapter(groupId: string, cityId: string, name: string): Promise<string> {
    const city = await this.db.city.findUnique({ where: { id: cityId }, select: { id: true } });
    if (!city) throw new ApiError(HttpStatus.BAD_REQUEST, 'CITY_NOT_FOUND', 'Unknown city');
    const groupCity = await this.db.groupCity.upsert({
      where: { groupId_cityId: { groupId, cityId } },
      create: { groupId, cityId },
      update: { deletedAt: null },
      select: { id: true },
    });
    const existing = await this.db.groupChapter.findFirst({
      where: { groupCityId: groupCity.id, name: { equals: name, mode: 'insensitive' } },
      select: { id: true },
    });
    if (existing) return existing.id;
    try {
      const chapter = await this.db.groupChapter.create({
        data: { groupCityId: groupCity.id, name },
        select: { id: true },
      });
      return chapter.id;
    } catch (error) {
      // Created by someone else at the same moment.
      if ((error as { code?: string }).code !== 'P2002') throw error;
      const row = await this.db.groupChapter.findFirstOrThrow({
        where: { groupCityId: groupCity.id, name },
        select: { id: true },
      });
      return row.id;
    }
  }

  /** Admin: adds a chapter to a group in a city. */
  async addChapter(groupId: string, cityId: string, name: string): Promise<BusinessGroupView> {
    const group = await this.db.businessGroup.findUnique({
      where: { id: groupId },
      select: { id: true },
    });
    if (!group) throw new ApiError(HttpStatus.NOT_FOUND, 'GROUP_NOT_FOUND', 'Group not found');
    await this.findOrCreateChapter(groupId, cityId, name);
    return this.group(groupId);
  }

  /** Admin: adds a business category. */
  async createCategory(name: string, actorUserId: string, meta: RequestMeta) {
    const slug = slugify(name);
    if (!slug) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'NAME_INVALID',
        'The name has no letters or digits',
      );
    }
    const existing = await this.db.businessCategory.findFirst({
      where: { OR: [{ name: { equals: name, mode: 'insensitive' } }, { slug }] },
      select: { id: true },
    });
    if (existing) {
      throw new ApiError(HttpStatus.CONFLICT, 'CATEGORY_EXISTS', 'This category is already listed');
    }
    return this.db.$transaction(async (tx) => {
      const category = await tx.businessCategory.create({
        data: { name, slug },
        select: { id: true, name: true },
      });
      await this.audit.record(
        {
          actorUserId,
          action: 'masterdata.category_created',
          entityType: 'business_category',
          entityId: category.id,
          metadata: { name },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
        tx,
      );
      return category;
    });
  }

  private async group(id: string): Promise<BusinessGroupView> {
    const group = (await this.groups()).find((g) => g.id === id);
    if (!group) throw new ApiError(HttpStatus.NOT_FOUND, 'GROUP_NOT_FOUND', 'Group not found');
    return group;
  }

  async createCompany(input: CreateCompanyInput, actorUserId: string, meta: RequestMeta) {
    if (!normalizeCompanyName(input.name)) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'NAME_INVALID',
        'The name has no letters or digits',
      );
    }
    const spellings = uniqueSpellings([input.name, ...(input.aliases ?? [])]);
    return this.db.$transaction(async (tx) => {
      await this.assertReferences(tx, input);
      await this.assertAliasesFree(tx, spellings);
      const company = await tx.company.create({
        data: {
          name: input.name,
          slug: await this.freeSlug(tx, input.name),
          industryId: input.industryId ?? null,
          cityId: input.cityId ?? null,
          website: input.website ?? null,
          aliases: { create: spellings },
        },
        select: companySelect,
      });
      await this.audit.record(
        {
          actorUserId,
          action: 'masterdata.company_created',
          entityType: 'company',
          entityId: company.id,
          metadata: { name: company.name, aliases: spellings.map((s) => s.alias) },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
        tx,
      );
      return company;
    });
  }

  /**
   * A member adds a company that is not in the list yet. A name that matches an existing
   * spelling returns that company instead. New companies start unverified.
   */
  async findOrCreateByName(name: string, actorUserId: string, meta: RequestMeta) {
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
      select: {
        company: { select: { id: true, name: true, isVerified: true, mergedIntoId: true } },
      },
    });
    if (alias) {
      const target = alias.company.mergedIntoId
        ? await this.db.company.findUnique({
            where: { id: alias.company.mergedIntoId },
            select: { id: true, name: true, isVerified: true },
          })
        : alias.company;
      if (target)
        return { id: target.id, name: target.name, isVerified: target.isVerified, created: false };
    }
    const company = await this.createCompany({ name }, actorUserId, meta);
    return { id: company.id, name: company.name, isVerified: company.isVerified, created: true };
  }

  async addAlias(companyId: string, alias: string, actorUserId: string, meta: RequestMeta) {
    const [spelling] = uniqueSpellings([alias]);
    if (!spelling) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'ALIAS_EMPTY',
        'The alias has no letters or digits',
      );
    }
    return this.db.$transaction(async (tx) => {
      const company = await tx.company.findFirst({
        where: { id: companyId, mergedIntoId: null },
        select: { id: true },
      });
      if (!company)
        throw new ApiError(HttpStatus.NOT_FOUND, 'COMPANY_NOT_FOUND', 'Company not found');
      await this.assertAliasesFree(tx, [spelling]);
      await tx.companyAlias.create({ data: { companyId, ...spelling } });
      await this.audit.record(
        {
          actorUserId,
          action: 'masterdata.alias_added',
          entityType: 'company',
          entityId: companyId,
          metadata: { alias: spelling.alias },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
        tx,
      );
      return tx.company.findUniqueOrThrow({ where: { id: companyId }, select: companySelect });
    });
  }

  /**
   * Inserts the default industries, departments, seniority levels, cities and business groups.
   * Idempotent: existing rows (matched by their unique name) are left as they are, so admin
   * edits survive re-running the seed.
   */
  async seedReferenceData(): Promise<Record<string, number>> {
    const data = REFERENCE_DATA;
    const [industries, departments, seniorityLevels, cities, businessGroups, businessCategories] =
      await Promise.all([
        this.db.industry.createMany({
          data: data.industries.map((name) => ({ name })),
          skipDuplicates: true,
        }),
        this.db.department.createMany({
          data: data.departments.map((name) => ({ name })),
          skipDuplicates: true,
        }),
        this.db.seniorityLevel.createMany({
          data: data.seniorityLevels.map((level) => ({ ...level })),
          skipDuplicates: true,
        }),
        this.db.city.createMany({
          data: data.cities.map((city) => ({ ...city })),
          skipDuplicates: true,
        }),
        this.db.businessGroup.createMany({
          data: data.businessGroups.map((group) => ({ ...group, slug: slugify(group.name) })),
          skipDuplicates: true,
        }),
        this.db.businessCategory.createMany({
          data: data.businessCategories.map((name) => ({ name, slug: slugify(name) })),
          skipDuplicates: true,
        }),
      ]);
    return {
      industries: industries.count,
      departments: departments.count,
      seniorityLevels: seniorityLevels.count,
      cities: cities.count,
      businessGroups: businessGroups.count,
      businessCategories: businessCategories.count,
    };
  }

  /**
   * Adds the starter companies (verified) unless one of their spellings already exists.
   * Called by the seed CLI only. Returns the number of companies added.
   */
  async seedStarterCompanies(): Promise<number> {
    const industries = new Map(
      (await this.db.industry.findMany({ select: { id: true, name: true } })).map((i) => [
        i.name,
        i.id,
      ]),
    );
    let created = 0;
    for (const starter of STARTER_COMPANIES) {
      const spellings = uniqueSpellings([starter.name, ...starter.aliases]);
      const taken = await this.db.companyAlias.findFirst({
        where: { normalized: { in: spellings.map((s) => s.normalized) }, deletedAt: undefined },
        select: { id: true },
      });
      if (taken) continue;
      await this.db.company.create({
        data: {
          name: starter.name,
          slug: await this.freeSlug(this.db, starter.name),
          isVerified: true,
          industryId: industries.get(starter.industry) ?? null,
          aliases: { create: spellings },
        },
      });
      created += 1;
    }
    return created;
  }

  private async assertReferences(tx: DbOrTx, input: CreateCompanyInput): Promise<void> {
    if (input.industryId && !(await tx.industry.findUnique({ where: { id: input.industryId } }))) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'INDUSTRY_NOT_FOUND', 'Unknown industry');
    }
    if (input.cityId && !(await tx.city.findUnique({ where: { id: input.cityId } }))) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'CITY_NOT_FOUND', 'Unknown city');
    }
  }

  /** Each normalized spelling belongs to exactly one company. */
  private async assertAliasesFree(
    tx: DbOrTx,
    spellings: Array<{ alias: string; normalized: string }>,
  ): Promise<void> {
    const taken = await tx.companyAlias.findFirst({
      where: { normalized: { in: spellings.map((s) => s.normalized) }, deletedAt: undefined },
      select: { alias: true, companyId: true },
    });
    if (taken) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'ALIAS_TAKEN',
        `"${taken.alias}" already belongs to another company`,
        { alias: taken.alias, companyId: taken.companyId },
      );
    }
  }

  private async freeSlug(tx: DbOrTx, name: string): Promise<string> {
    const base = slugify(name) || 'company';
    for (let n = 1; ; n += 1) {
      const slug = n === 1 ? base : `${base}-${n}`;
      const existing = await tx.company.findFirst({
        where: { slug, deletedAt: undefined },
        select: { id: true },
      });
      if (!existing) return slug;
    }
  }
}

const companySelect = {
  id: true,
  name: true,
  slug: true,
  isVerified: true,
  website: true,
  industryId: true,
  cityId: true,
  aliases: {
    where: { deletedAt: null },
    orderBy: { createdAt: 'asc' },
    select: { id: true, alias: true },
  },
} as const;

/** Drops spellings that normalize to the same text or to nothing, keeping the first one. */
function uniqueSpellings(values: string[]): Array<{ alias: string; normalized: string }> {
  const seen = new Set<string>();
  const result: Array<{ alias: string; normalized: string }> = [];
  for (const value of values) {
    const alias = value.trim();
    const normalized = normalizeCompanyName(alias);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push({ alias, normalized });
  }
  return result;
}
