import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import {
  EMPTY_MEMBER_STATS,
  fileUrl,
  type LinkVisibility,
  type MemberCard,
  type MemberSearchResult,
  type MemberStats,
  type PersonProfileView,
  type PersonSummary,
  type SocialLink,
  type SocialPlatform,
} from '@rnp/shared';
import {
  MASTER_DATA,
  NETWORK_RELATIONS,
  type MasterDataReader,
  type NetworkRelations,
  type ProfileDirectory,
} from '../../contracts/index.js';
import { ApiError, PRISMA, UsersService, type Db } from '../../core/index.js';
import { MemberConnectionsService } from './member-connections.service.js';

const USER_OWNER = 'USER';
/** Members considered per directory search; results are ranked and paged from these. */
const DIRECTORY_POOL = 500;

export interface DirectoryQuery {
  q?: string;
  categoryId?: string;
  cityId?: string;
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
   * Resolved on use, not injected: the network module itself depends on this directory.
   * Null when the network module is not installed.
   */
  private relations(): NetworkRelations | null {
    try {
      return this.moduleRef.get<NetworkRelations>(NETWORK_RELATIONS, { strict: false });
    } catch {
      return null;
    }
  }

  /** Same reason: MemberConnectionsService uses this directory for names. */
  private memberConnections(): MemberConnectionsService {
    return this.moduleRef.get(MemberConnectionsService, { strict: false });
  }

  private async stats(userIds: string[]): Promise<Map<string, MemberStats>> {
    const relations = this.relations();
    return relations ? relations.memberStats(userIds) : new Map();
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
    const relations = isMe ? null : this.relations();
    const [introduced, memberConnection, badges, links, categories, companies, stats] =
      await Promise.all([
        relations ? relations.areConnected(viewerId, userId) : false,
        isMe ? null : this.memberConnections().stateBetween(viewerId, userId),
        this.masterData.badges([userId]),
        this.links(userId),
        this.masterData.categoriesOf([userId]),
        this.masterData.businessProfiles([userId]),
        this.stats([userId]),
      ]);
    const connected = introduced || memberConnection?.status === 'ACCEPTED';
    return {
      ...summary,
      bio: profile.bio,
      languages: profile.languages,
      categories: categories.get(userId) ?? [],
      companies: companies.get(userId) ?? [],
      badges: badges.get(userId) ?? [],
      socialLinks: isMe || connected ? links : links.filter((link) => link.visibility === 'PUBLIC'),
      stats: stats.get(userId) ?? { ...EMPTY_MEMBER_STATS },
      memberConnection,
      connected,
      isMe,
    };
  }

  /**
   * The member directory: active members by name or company, business category and city,
   * highest points first. With a category it also says how many members know someone in that
   * category (a count only; who they know stays private).
   */
  async search(viewerId: string, query: DirectoryQuery): Promise<MemberSearchResult> {
    const term = query.q?.trim();
    const pools: string[][] = [];
    if (query.categoryId) {
      pools.push(await this.masterData.membersInCategory(query.categoryId, DIRECTORY_POOL));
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
    const [first, ...rest] = pools;
    let ids = (first ?? []).filter((id) => id !== viewerId && rest.every((p) => p.includes(id)));

    const profiles = await this.users.profiles(ids);
    ids = ids.filter((id) => {
      const profile = profiles.get(id);
      return profile?.active && (!query.cityId || profile.cityId === query.cityId);
    });
    const stats = await this.stats(ids);
    const name = (id: string) => profiles.get(id)?.fullName ?? '';
    ids.sort(
      (a, b) =>
        (stats.get(b)?.points ?? 0) - (stats.get(a)?.points ?? 0) || name(a).localeCompare(name(b)),
    );
    const start = (query.page - 1) * query.pageSize;
    const relations = this.relations();
    return {
      items: await this.cards(ids.slice(start, start + query.pageSize), stats),
      page: query.page,
      pageSize: query.pageSize,
      total: ids.length,
      connectionsInCategory:
        query.categoryId && relations ? await relations.holdersInCategory(query.categoryId) : null,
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
    const stats = await this.stats(active);
    const local = (id: string) =>
      query.cityId && profiles.get(id)?.cityId === query.cityId ? 1 : 0;
    active.sort(
      (a, b) =>
        local(b) - local(a) ||
        (stats.get(b)?.points ?? 0) - (stats.get(a)?.points ?? 0) ||
        a.localeCompare(b),
    );
    return this.cards(active.slice(0, query.limit), stats);
  }

  private async cards(ids: string[], stats: Map<string, MemberStats>): Promise<MemberCard[]> {
    const [summaries, categories, badges] = await Promise.all([
      this.summaries(ids),
      this.masterData.categoriesOf(ids),
      this.masterData.badges(ids),
    ]);
    return ids.flatMap((id) => {
      const summary = summaries.get(id);
      if (!summary) return [];
      return [
        {
          ...summary,
          categories: categories.get(id) ?? [],
          badges: (badges.get(id) ?? []).filter((badge) => badge.verified),
          points: stats.get(id)?.points ?? 0,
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
