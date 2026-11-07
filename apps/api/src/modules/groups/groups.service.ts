import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { AnnouncementView, GroupSpaceView } from '@rnp/shared';
import {
  MASTER_DATA,
  PROFILE_DIRECTORY,
  type MasterDataReader,
  type ProfileDirectory,
} from '../../contracts/index.js';
import {
  ApiError,
  AuthorizationService,
  NotificationsService,
  PRISMA,
  type Db,
} from '../../core/index.js';
import { groupsPermissions } from './groups.manifest.js';

/** Members notified of one announcement at most. */
const MAX_NOTIFIED = 2000;
const PREVIEW_LENGTH = 140;

export interface AnnouncementInput {
  title: string;
  body: string;
  cityId?: string;
  chapterId?: string;
  pinned?: boolean;
}

const select = {
  id: true,
  groupId: true,
  cityId: true,
  chapterId: true,
  title: true,
  body: true,
  pinned: true,
  authorId: true,
  createdAt: true,
  city: { select: { name: true } },
  chapter: { select: { name: true } },
} as const;

type Row = {
  id: string;
  groupId: string;
  cityId: string | null;
  chapterId: string | null;
  title: string;
  body: string;
  pinned: boolean;
  authorId: string;
  createdAt: Date;
  city: { name: string } | null;
  chapter: { name: string } | null;
};

/**
 * Group spaces. Verified members of a group (and admins) read its announcements: those for the
 * whole group and those for their own city or chapter. Admins post them. The member
 * directory, asks feed and leaderboard of a space are the regular endpoints with a group filter.
 */
@Injectable()
export class GroupsService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(MASTER_DATA) private readonly masterData: MasterDataReader,
    @Inject(PROFILE_DIRECTORY) private readonly directory: ProfileDirectory,
    private readonly authz: AuthorizationService,
    private readonly notifications: NotificationsService,
  ) {}

  private async canPost(userId: string): Promise<boolean> {
    const ctx = await this.authz.getContext(userId);
    return ctx?.permissions.includes(groupsPermissions.announce) ?? false;
  }

  async space(viewerId: string, groupId: string): Promise<GroupSpaceView> {
    const [overview, memberships, canPost] = await Promise.all([
      this.masterData.groupOverview(groupId),
      this.masterData.membershipsOf(viewerId),
      this.canPost(viewerId),
    ]);
    if (!overview) throw new ApiError(HttpStatus.NOT_FOUND, 'GROUP_NOT_FOUND', 'Group not found');
    const mine = memberships.filter((m) => m.groupId === groupId);
    const best =
      mine.find((m) => m.status === 'VERIFIED') ??
      mine.find((m) => m.status === 'PENDING') ??
      mine[0];
    const { group } = overview;
    return {
      id: group.id,
      name: group.name,
      website: group.website,
      logoUrl: group.logoUrl,
      verifiedMembers: overview.verifiedMembers,
      canRead: canPost || best?.status === 'VERIFIED',
      canPost,
      myMembership: best ? { status: best.status, chapterName: best.chapterName } : null,
      cities: group.cities.map((c) => ({
        id: c.city.id,
        name: c.city.name,
        chapters: c.chapters.map((ch) => ({
          id: ch.id,
          name: ch.name,
          verifiedMembers: overview.chapterMembers.get(ch.id) ?? 0,
        })),
      })),
    };
  }

  async announcements(
    viewerId: string,
    groupId: string,
    filter: { cityId?: string; chapterId?: string },
  ): Promise<AnnouncementView[]> {
    const [memberships, canPost] = await Promise.all([
      this.masterData.membershipsOf(viewerId),
      this.canPost(viewerId),
    ]);
    const verified = memberships.filter((m) => m.groupId === groupId && m.status === 'VERIFIED');
    if (!canPost && verified.length === 0) {
      throw new ApiError(
        HttpStatus.FORBIDDEN,
        'GROUP_MEMBERS_ONLY',
        'Announcements are for verified members of this group',
      );
    }
    // Members see group-wide announcements and those for their own cities and chapters.
    const scope = canPost
      ? {}
      : {
          OR: [
            { cityId: null, chapterId: null },
            {
              cityId: { in: verified.map((m) => m.cityId).filter((id): id is string => !!id) },
              chapterId: null,
            },
            {
              chapterId: {
                in: verified.map((m) => m.chapterId).filter((id): id is string => !!id),
              },
            },
          ],
        };
    const rows = (await this.db.groupAnnouncement.findMany({
      where: {
        groupId,
        ...scope,
        ...(filter.chapterId ? { chapterId: filter.chapterId } : {}),
        ...(filter.cityId && !filter.chapterId ? { cityId: filter.cityId } : {}),
      },
      orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }],
      take: 100,
      select,
    })) as Row[];
    return this.views(rows);
  }

  async post(
    authorId: string,
    groupId: string,
    input: AnnouncementInput,
  ): Promise<AnnouncementView> {
    const overview = await this.masterData.groupOverview(groupId);
    if (!overview) throw new ApiError(HttpStatus.NOT_FOUND, 'GROUP_NOT_FOUND', 'Group not found');
    let cityId = input.cityId ?? null;
    if (input.chapterId) {
      const city = overview.group.cities.find((c) =>
        c.chapters.some((ch) => ch.id === input.chapterId),
      );
      if (!city) {
        throw new ApiError(
          HttpStatus.BAD_REQUEST,
          'CHAPTER_NOT_FOUND',
          'Unknown chapter for this group',
        );
      }
      cityId = city.city.id;
    } else if (cityId && !overview.group.cities.some((c) => c.city.id === cityId)) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'CITY_NOT_FOUND',
        'This group has no chapters in that city',
      );
    }
    const row = (await this.db.groupAnnouncement.create({
      data: {
        groupId,
        cityId,
        chapterId: input.chapterId ?? null,
        title: input.title,
        body: input.body,
        pinned: input.pinned ?? false,
        authorId,
      },
      select,
    })) as Row;

    const members = await this.masterData.verifiedMembersOf(groupId, {
      ...(input.chapterId ? { chapterId: input.chapterId } : cityId ? { cityId } : {}),
    });
    const preview =
      input.body.length > PREVIEW_LENGTH
        ? `${input.body.slice(0, PREVIEW_LENGTH - 1)}…`
        : input.body;
    for (const userId of members.filter((id) => id !== authorId).slice(0, MAX_NOTIFIED)) {
      await this.notifications.send(
        {
          channel: 'IN_APP',
          templateKey: 'groups.announcement',
          recipient: { userId },
          variables: { groupName: overview.group.name, title: input.title, preview },
          data: { href: `/groups/${groupId}` },
        },
        { dedupeKey: `announcement-${row.id}-${userId}` },
      );
    }
    return (await this.views([row]))[0]!;
  }

  async remove(id: string): Promise<void> {
    const deleted = await this.db.groupAnnouncement.updateMany({
      where: { id },
      data: { deletedAt: new Date() },
    });
    if (deleted.count === 0) {
      throw new ApiError(HttpStatus.NOT_FOUND, 'ANNOUNCEMENT_NOT_FOUND', 'Announcement not found');
    }
  }

  private async views(rows: Row[]): Promise<AnnouncementView[]> {
    const people = await this.directory.summaries(rows.map((row) => row.authorId));
    return rows.map((row) => ({
      id: row.id,
      groupId: row.groupId,
      cityName: row.city?.name ?? null,
      chapterName: row.chapter?.name ?? null,
      title: row.title,
      body: row.body,
      pinned: row.pinned,
      author: people.get(row.authorId) ?? {
        userId: row.authorId,
        name: 'Admin',
        designation: null,
        companyName: null,
        cityName: null,
        photoUrl: null,
      },
      createdAt: row.createdAt.toISOString(),
    }));
  }
}
