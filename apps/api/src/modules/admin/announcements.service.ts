import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { PlatformAnnouncementView } from '@rnp/shared';
import { ApiError, AuditService, PRISMA, type Db, type RequestMeta } from '../../core/index.js';

export interface AnnouncementInput {
  title: string;
  body: string;
  important?: boolean;
  startsAt?: string;
  endsAt?: string;
}

const select = {
  id: true,
  title: true,
  body: true,
  important: true,
  startsAt: true,
  endsAt: true,
  createdAt: true,
} as const;

function toView(row: {
  id: string;
  title: string;
  body: string;
  important: boolean;
  startsAt: Date;
  endsAt: Date | null;
  createdAt: Date;
}): PlatformAnnouncementView {
  return {
    ...row,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Platform announcements: banners every member sees while they are current. */
@Injectable()
export class AnnouncementsService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  async current(): Promise<PlatformAnnouncementView[]> {
    const now = new Date();
    const rows = await this.db.platformAnnouncement.findMany({
      where: { startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
      orderBy: [{ important: 'desc' }, { startsAt: 'desc' }],
      take: 5,
      select,
    });
    return rows.map(toView);
  }

  async all(): Promise<PlatformAnnouncementView[]> {
    const rows = await this.db.platformAnnouncement.findMany({
      orderBy: { startsAt: 'desc' },
      take: 200,
      select,
    });
    return rows.map(toView);
  }

  async create(
    actorUserId: string,
    input: AnnouncementInput,
    meta: RequestMeta,
  ): Promise<PlatformAnnouncementView> {
    const startsAt = input.startsAt ? new Date(input.startsAt) : new Date();
    const endsAt = input.endsAt ? new Date(input.endsAt) : null;
    if (endsAt && endsAt <= startsAt) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'END_BEFORE_START',
        'The end must be after the start',
      );
    }
    const row = await this.db.platformAnnouncement.create({
      data: {
        title: input.title,
        body: input.body,
        important: input.important ?? false,
        startsAt,
        endsAt,
        createdById: actorUserId,
      },
      select,
    });
    await this.audit.record({
      actorUserId,
      action: 'admin.announcement_published',
      entityType: 'platform_announcement',
      entityId: row.id,
      metadata: { title: row.title },
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    });
    return toView(row);
  }

  async remove(actorUserId: string, id: string, meta: RequestMeta): Promise<void> {
    const updated = await this.db.platformAnnouncement.updateMany({
      where: { id },
      data: { deletedAt: new Date() },
    });
    if (updated.count === 0) {
      throw new ApiError(HttpStatus.NOT_FOUND, 'ANNOUNCEMENT_NOT_FOUND', 'Announcement not found');
    }
    await this.audit.record({
      actorUserId,
      action: 'admin.announcement_removed',
      entityType: 'platform_announcement',
      entityId: id,
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    });
  }
}
