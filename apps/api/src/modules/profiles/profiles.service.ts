import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import {
  EMPTY_MEMBER_STATS,
  fileUrl,
  LEVELS,
  type BrowseItem,
  type BrowseResult,
  type Level,
  type LinkVisibility,
  type MemberCard,
  type MemberSearchResult,
  type PersonProfileView,
  type PersonSummary,
  type PointsSummary,
  type RatingSummary,
  type SocialLink,
  type SocialPlatform,
} from '@rnp/shared';
import {
  MASTER_DATA,
  NETWORK_RELATIONS,
  POINTS_READER,
  TESTIMONIALS_READER,
  type MasterDataReader,
  type NetworkRelations,
  type PointsReader,
  type ProfileDirectory,
  type TestimonialsReader,
} from '../../contracts/index.js';
import { ApiError, PRISMA, UsersService, type Db } from '../../core/index.js';
import { MemberConnectionsService } from './member-connections.service.js';

const USER_OWNER = 'USER';
/** Members considered per directory search; results are ranked and paged from these. */
const DIRECTORY_POOL = 500;
const NO_POINTS: PointsSummary = { points: 0, monthlyPoints: 0, level: 'BRONZE' };
/** Members and listed contacts considered per Browse search. */
const BROWSE_POOL = 200;

export interface DirectoryQuery {
  q?: string;
  categoryId?: string;
  cityId?: string;
  groupId?: string;
  chapterId?: string;
  industryId?: string;
  /** At this level or above. */
  level?: Level;
  minPoints?: number;
  page: number;
  pageSize: number;
}

/**
 * Builds what members see of each other. Implements the PROFILE_DIRECTORY contract so other
 * modules show names, designations and companies without reading profile tables.
 */
@Injectable()
export class ProfilesService implements ProfileDirectory {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly users: UsersService,
    @Inject(MASTER_DATA) private readonly masterData: MasterDataReader,
    private readonly moduleRef: ModuleRef,
  ) {}

  /**
   * Contracts of modules that themselves depend on this directory (network, points,
   * testimonials) are resolved on use, not injected. Null when the module is not installed.
   */
  private optional<T>(token: symbol): T | null {
    try {
      return this.moduleRef.get<T>(token, { strict: false });
    } catch {
      return null;
    }
  }

  private relations(): NetworkRelations | null {
    return this.optional<NetworkRelations>(NETWORK_RELATIONS);
  }

  /** Same reason: MemberConnectionsService uses this directory for names. */
  private memberConnections(): MemberConnectionsService {
    return this.moduleRef.get(MemberConnectionsService, { strict: false });
  }

  private async points(userIds: string[]): Promise<Map<string, PointsSummary>> {
    const reader = this.optional<PointsReader>(POINTS_READER);
    return reader ? reader.summaries(userIds) : new Map();
  }

  private async ratings(userIds: string[]): Promise<Map<string, RatingSummary>> {
    const reader = this.optional<TestimonialsReader>(TESTIMONIALS_READER);
    return reader ? reader.ratings(userIds) : new Map();
  }

  async summaries(userIds: string[]): Promise<Map<string, PersonSummary>> {
    const profiles = await this.users.profiles(userIds);
    if (profiles.size === 0) return new Map();
    const [companies, lookups] = await Promise.all([
      this.masterData.primaryCompanies([...profiles.keys()]),
      this.masterData.lookups(),
    ]);
    const cityNames = new Map(lookups.cities.map((city) => [city.id, city.name]));
    const result = new Map<string, PersonSummary>();
    for (const profile of profiles.values()) {
      result.set(profile.userId, {
        userId: profile.userId,
        name: profile.fullName ?? 'Member',
        designation: profile.designation,
        companyName: companies.get(profile.userId)?.name ?? null,
        cityName: profile.cityId ? (cityNames.get(profile.cityId) ?? null) : null,
        photoUrl: fileUrl(profile.photoFileId),
      });
    }
    return result;
  }

  async person(viewerId: string, userId: string): Promise<PersonProfileView> {
    const [profiles, summaries] = await Promise.all([
      this.users.profiles([userId]),
      this.summaries([userId]),
    ]);
    const profile = profiles.get(userId);
    const summary = summaries.get(userId);
    if (!profile || !summary) {
      throw new ApiError(HttpStatus.NOT_FOUND, 'PERSON_NOT_FOUND', 'This member was not found');
    }
    const isMe = viewerId === userId;
    const relations = this.relations();
    const pointsReader = this.optional<PointsReader>(POINTS_READER);
    const [
      introduced,
      memberConnection,
      badges,
      links,
      categories,
      companies,
      stats,
      points,
      achievements,
      ratings,
    ] = await Promise.all([
      relations && !isMe ? relations.areConnected(viewerId, userId) : false,
      isMe ? null : this.memberConnections().stateBetween(viewerId, userId),
      this.masterData.badges([userId]),
      this.links(userId),
      this.masterData.categoriesOf([userId]),
      this.masterData.businessProfiles([userId]),
      relations ? relations.memberStats([userId]) : new Map(),
      this.points([userId]),
      pointsReader ? pointsReader.achievements(userId) : [],
      this.ratings([userId]),
    ]);
    const connected = introduced || memberConnection?.status === 'ACCEPTED';
    const mine = points.get(userId) ?? NO_POINTS;
    return {
      ...summary,
      bio: profile.bio,
      languages: profile.languages,
      categories: categories.get(userId) ?? [],
      companies: companies.get(userId) ?? [],
      badges: badges.get(userId) ?? [],
      socialLinks: isMe || connected ? links : links.filter((link) => link.visibility === 'PUBLIC'),
      stats: { ...EMPTY_MEMBER_STATS, ...stats.get(userId), points: mine.points },
      verified: profile.verified,
      level: mine.level,
      achievements,
      rating: ratings.get(userId) ?? { count: 0, average: null },
      memberConnection,
      connected,
      isMe,
    };
  }

  /**
   * The member directory: active members by name or company, business category, city,
   * business group and chapter, company industry, level and points; highest points first.
   * With a category it also says how many members know someone in that category (a count
   * only; who they know stays private).
   */
  async search(viewerId: string, query: DirectoryQuery): Promise<MemberSearchResult> {
    const term = query.q?.trim();
    const pools: string[][] = [];
    if (query.categoryId) {
      pools.push(await this.masterData.membersInCategory(query.categoryId, DIRECTORY_POOL));
    }
    // With a group, the city means the group's chapters in that city (group spaces).
    const groupCity = query.groupId && !query.chapterId ? query.cityId : undefined;
    if (query.groupId) {
      pools.push(
        await this.masterData.verifiedMembersOf(
          query.groupId,
          query.chapterId ? { chapterId: query.chapterId } : groupCity ? { cityId: groupCity } : {},
        ),
      );
    }
    if (query.industryId) {
      pools.push(await this.masterData.membersInIndustry(query.industryId, DIRECTORY_POOL));
    }
    if (term) {
      const companyIds = (await this.masterData.searchCompanies(term, 10)).map((c) => c.id);
      const [byName, byCompany] = await Promise.all([
        this.users.searchMemberIds(term, DIRECTORY_POOL),
        this.masterData.membersOfCompanies(companyIds, DIRECTORY_POOL),
      ]);
      pools.push([...new Set([...byName, ...byCompany])]);
    }
    if (pools.length === 0) pools.push(await this.users.activeMemberIds(DIRECTORY_POOL));
    const [first, ...rest] = pools.map((pool) => new Set(pool));
    let ids = [...(first ?? [])].filter((id) => id !== viewerId && rest.every((p) => p.has(id)));

    const profiles = await this.users.profiles(ids);
    ids = ids.filter((id) => {
      const profile = profiles.get(id);
      return profile?.active && (!query.cityId || groupCity || profile.cityId === query.cityId);
    });
    const points = await this.points(ids);
    const minLevel = query.level ? LEVELS.indexOf(query.level) : 0;
    ids = ids.filter((id) => {
      const p = points.get(id) ?? NO_POINTS;
      return p.points >= (query.minPoints ?? 0) && LEVELS.indexOf(p.level) >= minLevel;
    });
    const name = (id: string) => profiles.get(id)?.fullName ?? '';
    ids.sort(
      (a, b) =>
        (points.get(b)?.points ?? 0) - (points.get(a)?.points ?? 0) ||
        name(a).localeCompare(name(b)),
    );
    const start = (query.page - 1) * query.pageSize;
    const relations = this.relations();
    return {
      items: await this.cards(ids.slice(start, start + query.pageSize), points),
      page: query.page,
      pageSize: query.pageSize,
      total: ids.length,
      connectionsInCategory:
        query.categoryId && relations ? await relations.holdersInCategory(query.categoryId) : null,
    };
  }

  /**
   * The public Browse page: members (name, company, categories) and contacts that members
   * listed with consent (name, company, category, and the member who knows them). A search
   * text or a category is required, so the whole directory cannot be listed at once.
   */
  async browse(query: {
    q?: string;
    categoryId?: string;
    page: number;
    pageSize: number;
  }): Promise<BrowseResult> {
    const term = query.q?.trim() ?? '';
    const empty = { items: [], page: query.page, pageSize: query.pageSize, total: 0 };
    if (term.length < 2 && !query.categoryId) return empty;

    const companyIds =
      term.length >= 2 ? (await this.masterData.searchCompanies(term, 10)).map((c) => c.id) : [];
    const pools: Array<Set<string>> = [];
    if (query.categoryId) {
      pools.push(new Set(await this.masterData.membersInCategory(query.categoryId, BROWSE_POOL)));
    }
    if (term.length >= 2) {
      const [byName, byCompany] = await Promise.all([
        this.users.searchMemberIds(term, BROWSE_POOL),
        this.masterData.membersOfCompanies(companyIds, BROWSE_POOL),
      ]);
      pools.push(new Set([...byName, ...byCompany]));
    }
    const [first, ...rest] = pools;
    const candidates = [...(first ?? [])].filter((id) => rest.every((pool) => pool.has(id)));
    const profiles = await this.users.profiles(candidates);
    const memberIds = candidates.filter((id) => profiles.get(id)?.active);

    const relations = this.relations();
    const contacts = relations
      ? await relations.listedContacts({
          ...(term.length >= 2 ? { text: term } : {}),
          companyIds,
          ...(query.categoryId ? { categoryId: query.categoryId } : {}),
          limit: BROWSE_POOL,
        })
      : [];
    const [summaries, categories, holders] = await Promise.all([
      this.summaries([...memberIds, ...contacts.map((c) => c.holderId)]),
      this.masterData.categoriesOf(memberIds),
      this.users.profiles(contacts.map((c) => c.holderId)),
    ]);

    const members: BrowseItem[] = memberIds
      .flatMap((id) => {
        const person = summaries.get(id);
        return person
          ? [
              {
                kind: 'MEMBER' as const,
                userId: id,
                name: person.name,
                companyName: person.companyName,
                categories: (categories.get(id) ?? []).map((c) => c.name),
              },
            ]
          : [];
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    const listed: BrowseItem[] = contacts.flatMap((contact) => {
      const holder = summaries.get(contact.holderId);
      // Only through members whose account is active.
      if (!holder || !holders.get(contact.holderId)?.active) return [];
      return [
        {
          kind: 'CONTACT' as const,
          id: contact.id,
          name: contact.name,
          companyName: contact.companyName,
          category: contact.category,
          via: { userId: holder.userId, name: holder.name },
        },
      ];
    });
    const items = [...members, ...listed];
    const start = (query.page - 1) * query.pageSize;
    return {
      items: items.slice(start, start + query.pageSize),
      page: query.page,
      pageSize: query.pageSize,
      total: items.length,
    };
  }

  /**
   * Members to suggest for an ask in a business category: members who list the category,
   * those in the asker's chosen city first, then by points.
   */
  async suggestions(
    viewerId: string,
    query: { categoryId: string; cityId?: string; limit: number },
  ): Promise<MemberCard[]> {
    const ids = (await this.masterData.membersInCategory(query.categoryId, DIRECTORY_POOL)).filter(
      (id) => id !== viewerId,
    );
    const profiles = await this.users.profiles(ids);
    const active = ids.filter((id) => profiles.get(id)?.active);
    const points = await this.points(active);
    const local = (id: string) =>
      query.cityId && profiles.get(id)?.cityId === query.cityId ? 1 : 0;
    active.sort(
      (a, b) =>
        local(b) - local(a) ||
        (points.get(b)?.points ?? 0) - (points.get(a)?.points ?? 0) ||
        a.localeCompare(b),
    );
    return this.cards(active.slice(0, query.limit), points);
  }

  private async cards(ids: string[], points: Map<string, PointsSummary>): Promise<MemberCard[]> {
    const [summaries, categories, badges, profiles] = await Promise.all([
      this.summaries(ids),
      this.masterData.categoriesOf(ids),
      this.masterData.badges(ids),
      this.users.profiles(ids),
    ]);
    return ids.flatMap((id) => {
      const summary = summaries.get(id);
      if (!summary) return [];
      const p = points.get(id) ?? NO_POINTS;
      return [
        {
          ...summary,
          categories: categories.get(id) ?? [],
          badges: (badges.get(id) ?? []).filter((badge) => badge.verified),
          points: p.points,
          level: p.level,
          verified: profiles.get(id)?.verified ?? false,
        },
      ];
    });
  }

  async links(userId: string): Promise<SocialLink[]> {
    const rows = await this.db.socialLink.findMany({
      where: { ownerType: USER_OWNER, ownerId: userId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: { platform: true, url: true, visibility: true },
    });
    return rows.map((row) => ({
      platform: row.platform as SocialPlatform,
      url: row.url,
      visibility: row.visibility as LinkVisibility,
    }));
  }

  /** Replaces all of the user's links; one link per platform. */
  async setLinks(userId: string, links: SocialLink[]): Promise<SocialLink[]> {
    const platforms = new Set(links.map((link) => link.platform));
    if (platforms.size !== links.length) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'DUPLICATE_PLATFORM', 'Add one link per platform');
    }
    await this.db.$transaction([
      this.db.socialLink.deleteMany({ where: { ownerType: USER_OWNER, ownerId: userId } }),
      this.db.socialLink.createMany({
        data: links.map((link, index) => ({
          ownerType: USER_OWNER,
          ownerId: userId,
          platform: link.platform,
          url: link.url,
          visibility: link.visibility,
          sortOrder: index,
        })),
      }),
    ]);
    return this.links(userId);
  }

  async eraseFor(userId: string): Promise<void> {
    await this.db.socialLink.deleteMany({ where: { ownerType: USER_OWNER, ownerId: userId } });
  }
}
