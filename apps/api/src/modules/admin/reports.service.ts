import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type {
  ModerationItemView,
  PersonSummary,
  ReportReason,
  ReportStatus,
  ReportView,
} from '@rnp/shared';
import { PROFILE_DIRECTORY, type ProfileDirectory } from '../../contracts/index.js';
import {
  ApiError,
  AuditService,
  EventBus,
  ModerationRegistry,
  NotificationsService,
  pageArgs,
  PRISMA,
  RateLimiter,
  type Db,
  type ModerationItem,
  type PageQueryDto,
  type Paginated,
  type RequestMeta,
} from '../../core/index.js';

/** Reports one member may file per day. */
const REPORTS_PER_DAY = 20;
const QUEUE_LIMIT = 50;

export interface ReportInput {
  targetType: string;
  targetId: string;
  reason: ReportReason;
  details?: string;
}

export interface Resolution {
  outcome: 'UPHELD' | 'DISMISSED';
  note?: string;
  /** Upheld only: hide or close the content. */
  takeDown?: boolean;
  /** Upheld only: apply the spam penalty to the member responsible. */
  penalize?: boolean;
}

const select = {
  id: true,
  reporterId: true,
  targetType: true,
  targetId: true,
  reason: true,
  details: true,
  status: true,
  resolutionNote: true,
  resolvedAt: true,
  createdAt: true,
} as const;

type Row = {
  id: string;
  reporterId: string;
  targetType: string;
  targetId: string;
  reason: ReportReason;
  details: string | null;
  status: ReportStatus;
  resolutionNote: string | null;
  resolvedAt: Date | null;
  createdAt: Date;
};

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'P2002';
}

/**
 * Reports and moderation. Content types come from the moderation registry: each module
 * describes and takes down its own content, so moderators see what was reported without this
 * module reading other modules' tables.
 */
@Injectable()
export class ReportsService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(PROFILE_DIRECTORY) private readonly directory: ProfileDirectory,
    private readonly registry: ModerationRegistry,
    private readonly events: EventBus,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly rateLimiter: RateLimiter,
  ) {}

  private target(type: string) {
    const target = this.registry.get(type);
    if (!target) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'UNKNOWN_TARGET', 'This cannot be reported');
    }
    return target;
  }

  async create(reporterId: string, input: ReportInput): Promise<{ id: string }> {
    const item = await this.target(input.targetType).describe(input.targetId);
    if (!item) throw new ApiError(HttpStatus.NOT_FOUND, 'TARGET_NOT_FOUND', 'Content not found');
    if (item.ownerId === reporterId) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'OWN_CONTENT',
        'You cannot report your own content',
      );
    }
    const check = await this.rateLimiter.consume(`report:${reporterId}`, REPORTS_PER_DAY, 86_400);
    if (!check.allowed) {
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'RATE_LIMITED',
        'You sent many reports today. Try again tomorrow.',
        { retryAfterSeconds: check.retryAfterSeconds },
      );
    }
    try {
      return await this.db.$transaction(async (tx) => {
        const row = await tx.report.create({
          data: {
            reporterId,
            targetType: input.targetType,
            targetId: input.targetId,
            reason: input.reason,
            details: input.details ?? null,
          },
          select: { id: true },
        });
        await this.events.publish(
          tx,
          'report.created',
          { reportId: row.id, targetType: input.targetType, targetId: input.targetId },
          { actorUserId: reporterId, aggregateType: 'report', aggregateId: row.id },
        );
        return row;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiError(HttpStatus.CONFLICT, 'ALREADY_REPORTED', 'You already reported this');
      }
      throw error;
    }
  }

  async list(query: PageQueryDto & { status?: ReportStatus }): Promise<Paginated<ReportView>> {
    const where = { status: query.status ?? ('OPEN' as const) };
    const [rows, total] = await Promise.all([
      this.db.report.findMany({
        where,
        orderBy: { createdAt: where.status === 'OPEN' ? 'asc' : 'desc' },
        ...pageArgs(query),
        select,
      }) as Promise<Row[]>,
      this.db.report.count({ where }),
    ]);
    const openCounts = await this.db.report.groupBy({
      by: ['targetType', 'targetId'],
      where: {
        status: 'OPEN',
        OR: rows.map((row) => ({ targetType: row.targetType, targetId: row.targetId })),
      },
      _count: { _all: true },
    });
    const items = await this.describeAll(rows.map((row) => [row.targetType, row.targetId]));
    const people = await this.directory.summaries([
      ...rows.map((row) => row.reporterId),
      ...[...items.values()].flatMap((item) => (item?.ownerId ? [item.ownerId] : [])),
    ]);
    return {
      items: rows.map((row) => {
        const item = items.get(`${row.targetType}:${row.targetId}`) ?? null;
        return {
          id: row.id,
          targetType: row.targetType,
          targetId: row.targetId,
          reason: row.reason,
          details: row.details,
          status: row.status,
          reporter: this.person(people, row.reporterId),
          target: item ? this.view(row.targetType, row.targetId, item, people) : null,
          openReportsOnTarget:
            openCounts.find((c) => c.targetType === row.targetType && c.targetId === row.targetId)
              ?._count._all ?? 0,
          resolutionNote: row.resolutionNote,
          resolvedAt: row.resolvedAt?.toISOString() ?? null,
          createdAt: row.createdAt.toISOString(),
        };
      }),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  /**
   * Decides a report. The decision covers every open report about the same content, so a
   * spammer reported by ten members is handled (and penalised) once.
   */
  async resolve(
    actorUserId: string,
    id: string,
    resolution: Resolution,
    meta: RequestMeta,
  ): Promise<{ resolved: number }> {
    const report = (await this.db.report.findUnique({ where: { id }, select })) as Row | null;
    if (!report) throw new ApiError(HttpStatus.NOT_FOUND, 'REPORT_NOT_FOUND', 'Report not found');
    if (report.status !== 'OPEN') {
      throw new ApiError(HttpStatus.CONFLICT, 'REPORT_RESOLVED', 'This report was already decided');
    }
    const upheld = resolution.outcome === 'UPHELD';
    const target = this.registry.get(report.targetType);
    const item = target ? await target.describe(report.targetId) : null;
    if (upheld && resolution.takeDown && target && item) {
      await target.takeDown(report.targetId, resolution.note ?? 'Reported content', actorUserId);
    }
    const sameTarget = {
      targetType: report.targetType,
      targetId: report.targetId,
      status: 'OPEN' as const,
    };
    const reporters = await this.db.report.findMany({
      where: sameTarget,
      select: { reporterId: true },
    });
    const resolved = await this.db.$transaction(async (tx) => {
      const updated = await tx.report.updateMany({
        where: sameTarget,
        data: {
          status: resolution.outcome,
          resolutionNote: resolution.note ?? null,
          resolvedById: actorUserId,
          resolvedAt: new Date(),
        },
      });
      await this.audit.record(
        {
          actorUserId,
          action: upheld ? 'moderation.report_upheld' : 'moderation.report_dismissed',
          entityType: report.targetType.toLowerCase(),
          entityId: report.targetId,
          metadata: {
            reportId: id,
            reports: updated.count,
            takeDown: Boolean(upheld && resolution.takeDown),
            penalize: Boolean(upheld && resolution.penalize),
            note: resolution.note ?? null,
          },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
        tx,
      );
      await this.events.publish(
        tx,
        'report.resolved',
        {
          reportId: id,
          targetType: report.targetType,
          targetId: report.targetId,
          ownerId: item?.ownerId ?? null,
          outcome: resolution.outcome,
          penalize: Boolean(upheld && resolution.penalize),
          note: resolution.note ?? null,
        },
        { actorUserId, aggregateType: 'report', aggregateId: id },
      );
      return updated.count;
    });
    for (const { reporterId } of reporters) {
      await this.notifications.send(
        {
          channel: 'IN_APP',
          templateKey: 'admin.report_reviewed',
          recipient: { userId: reporterId },
          variables: { result: upheld ? 'took action' : 'found no problem' },
          data: {},
        },
        { dedupeKey: `report-reviewed-${id}-${reporterId}` },
      );
    }
    return { resolved };
  }

  types(): Array<{ type: string; label: string; reviewable: boolean }> {
    return this.registry.all().map((t) => ({
      type: t.type,
      label: t.label,
      reviewable: Boolean(t.recent),
    }));
  }

  /** The newest content of a kind, for moderators who review without waiting for reports. */
  async recent(type: string): Promise<ModerationItemView[]> {
    const target = this.target(type);
    if (!target.recent) return [];
    const ids = await target.recent(QUEUE_LIMIT);
    const items = await this.describeAll(ids.map((id) => [type, id]));
    const people = await this.directory.summaries(
      [...items.values()].flatMap((item) => (item?.ownerId ? [item.ownerId] : [])),
    );
    return ids.flatMap((id) => {
      const item = items.get(`${type}:${id}`);
      return item ? [this.view(type, id, item, people)] : [];
    });
  }

  async takeDown(
    actorUserId: string,
    type: string,
    id: string,
    reason: string,
    meta: RequestMeta,
  ): Promise<void> {
    const target = this.target(type);
    if (!(await target.describe(id))) {
      throw new ApiError(HttpStatus.NOT_FOUND, 'TARGET_NOT_FOUND', 'Content not found');
    }
    await target.takeDown(id, reason, actorUserId);
    await this.audit.record({
      actorUserId,
      action: 'moderation.taken_down',
      entityType: type.toLowerCase(),
      entityId: id,
      metadata: { reason },
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    });
  }

  async openCount(): Promise<number> {
    return this.db.report.count({ where: { status: 'OPEN' } });
  }

  async exportFor(userId: string) {
    return this.db.report.findMany({
      where: { reporterId: userId },
      orderBy: { createdAt: 'asc' },
      select: { targetType: true, reason: true, details: true, status: true, createdAt: true },
    });
  }

  async eraseFor(userId: string): Promise<void> {
    await this.db.report.deleteMany({ where: { reporterId: userId } });
  }

  private async describeAll(keys: Array<[string, string]>) {
    const result = new Map<string, ModerationItem | null>();
    for (const [type, id] of keys) {
      const key = `${type}:${id}`;
      if (result.has(key)) continue;
      result.set(key, (await this.registry.get(type)?.describe(id)) ?? null);
    }
    return result;
  }

  private view(
    type: string,
    id: string,
    item: ModerationItem,
    people: Map<string, PersonSummary>,
  ): ModerationItemView {
    return {
      type,
      typeLabel: this.registry.get(type)?.label ?? type,
      id,
      owner: item.ownerId ? this.person(people, item.ownerId) : null,
      title: item.title,
      text: item.text,
      href: item.href,
      visible: item.visible,
    };
  }

  private person(people: Map<string, PersonSummary>, userId: string): PersonSummary {
    return (
      people.get(userId) ?? {
        userId,
        name: 'Former member',
        designation: null,
        companyName: null,
        cityName: null,
        photoUrl: null,
      }
    );
  }
}
