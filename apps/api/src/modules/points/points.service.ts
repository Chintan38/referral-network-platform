import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  levelFor,
  LEVELS,
  POINT_RULES,
  type Achievement,
  type LeaderboardEntry,
  type Level,
  type MyPoints,
  type PointRule,
  type PointsEntryView,
  type PointsSummary,
} from '@rnp/shared';
import {
  MASTER_DATA,
  PROFILE_DIRECTORY,
  type MasterDataReader,
  type PointsReader,
  type ProfileDirectory,
} from '../../contracts/index.js';
import {
  ApiError,
  AuditService,
  EventBus,
  NotificationsService,
  PRISMA,
  SettingsService,
  UsersService,
  type Db,
  type PageQueryDto,
  type Paginated,
  type RequestMeta,
} from '../../core/index.js';
import { pointsSettings as S } from './points.manifest.js';

/** Rules that count as earning activity (for streaks and the per-pair cap). */
const EARNING_RULES: PointRule[] = [
  'INTRO_ACCEPTED',
  'INTRO_GIVEN',
  'BUSINESS_CLOSED',
  'TESTIMONIAL_RECEIVED',
];
const TOP = 10;
/** Members ranked before leaderboard filters (opt-outs, city, group) are applied. */
const CANDIDATE_POOL = 500;
const MAX_RANKED_IN_CITY = 5000;

export interface AwardInput {
  userId: string;
  rule: PointRule;
  points: number;
  /** The other member involved; enables the per-pair monthly cap. */
  counterpartId?: string | null;
  sourceType?: string;
  sourceId?: string;
  /** One entry per key: retried events never award twice. */
  key: string;
  note?: string | null;
  createdById?: string | null;
  /** When the activity happened (used when rebuilding the ledger). */
  at?: Date;
}

export interface LeaderboardQuery {
  period?: 'all' | 'month';
  cityId?: string;
  groupId?: string;
}

function monthStart(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

function monthKey(date: Date): string {
  return date.toISOString().slice(0, 7);
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'P2002';
}

/**
 * The points ledger. Points change only through award(), admin adjustments and reversals;
 * totals are sums of the ledger. Implements the POINTS_READER contract.
 */
@Injectable()
export class PointsService implements PointsReader {
  private readonly logger = new Logger(PointsService.name);

  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(MASTER_DATA) private readonly masterData: MasterDataReader,
    @Inject(PROFILE_DIRECTORY) private readonly directory: ProfileDirectory,
    private readonly settings: SettingsService,
    private readonly users: UsersService,
    private readonly events: EventBus,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /** What each rule is worth now. */
  async ruleValues(): Promise<Record<Exclude<PointRule, 'ADMIN_ADJUSTMENT' | 'REVERSAL'>, number>> {
    const n = (key: string) => this.settings.getNumber(key);
    const [accepted, given, closed, testimonial, profile, streak, spam] = await Promise.all([
      n(S.introAccepted),
      n(S.introGiven),
      n(S.businessClosed),
      n(S.testimonialReceived),
      n(S.profileComplete),
      n(S.monthlyStreak),
      n(S.spamReportUpheld),
    ]);
    return {
      INTRO_ACCEPTED: accepted,
      INTRO_GIVEN: given,
      BUSINESS_CLOSED: closed,
      TESTIMONIAL_RECEIVED: testimonial,
      PROFILE_COMPLETE: profile,
      MONTHLY_STREAK: streak,
      SPAM_REPORT_UPHELD: spam,
    };
  }

  async thresholds(): Promise<Record<Level, number>> {
    const [silver, gold, platinum] = await Promise.all([
      this.settings.getNumber(S.silver),
      this.settings.getNumber(S.gold),
      this.settings.getNumber(S.platinum),
    ]);
    return { BRONZE: 0, SILVER: silver, GOLD: gold, PLATINUM: platinum };
  }

  /**
   * Adds a ledger entry once per key. Anti-cheat: points from the same counterpart are capped
   * per calendar month; an entry over the cap is still recorded, with the points it was
   * allowed (possibly 0) and a note. Returns the points actually awarded, or null when the
   * key was already used.
   */
  async award(input: AwardInput): Promise<number | null> {
    const existing = await this.db.pointsEntry.findUnique({
      where: { idempotencyKey: input.key },
      select: { id: true },
    });
    if (existing) return null;
    const at = input.at ?? new Date();
    let points = input.points;
    let note = input.note ?? null;
    if (input.counterpartId && points > 0) {
      const cap = await this.settings.getNumber(S.pairMonthlyCap);
      const start = monthStart(at);
      const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
      const earned = await this.db.pointsEntry.aggregate({
        where: {
          userId: input.userId,
          counterpartId: input.counterpartId,
          rule: { in: EARNING_RULES },
          createdAt: { gte: start, lt: end },
        },
        _sum: { points: true },
      });
      const room = Math.max(0, cap - (earned._sum.points ?? 0));
      if (points > room) {
        note = `Monthly limit for points from the same member reached (${cap})`;
        points = room;
      }
    }
    const before = await this.total(input.userId);
    try {
      await this.db.$transaction(async (tx) => {
        await tx.pointsEntry.create({
          data: {
            userId: input.userId,
            rule: input.rule,
            points,
            counterpartId: input.counterpartId ?? null,
            sourceType: input.sourceType ?? null,
            sourceId: input.sourceId ?? null,
            idempotencyKey: input.key,
            note,
            createdById: input.createdById ?? null,
            createdAt: at,
          },
        });
        if (points !== 0) {
          await this.events.publish(
            tx,
            'points.awarded',
            { userId: input.userId, rule: input.rule, points },
            { aggregateType: 'user', aggregateId: input.userId },
          );
        }
      });
    } catch (error) {
      if (isUniqueViolation(error)) return null;
      throw error;
    }
    if (points > 0) await this.afterEarning(input.userId, input.rule, at, before, before + points);
    return points;
  }

  /** Streak bonus and level-up notification after points were earned. */
  private async afterEarning(
    userId: string,
    rule: PointRule,
    at: Date,
    before: number,
    after: number,
  ): Promise<void> {
    if (EARNING_RULES.includes(rule)) await this.maybeStreak(userId, at);
    const thresholds = await this.thresholds();
    const from = levelFor(before, thresholds);
    const to = levelFor(after, thresholds);
    if (to !== from) {
      await this.events.publish(
        null,
        'points.level_changed',
        { userId, from, to, points: after },
        { aggregateType: 'user', aggregateId: userId },
      );
    }
    if (LEVELS.indexOf(to) > LEVELS.indexOf(from)) {
      const label = to.charAt(0) + to.slice(1).toLowerCase();
      await this.notifications.send(
        {
          channel: 'IN_APP',
          templateKey: 'points.level_up',
          recipient: { userId },
          variables: { level: label, points: after },
          data: { href: '/points' },
        },
        { dedupeKey: `level-up-${userId}-${to}` },
      );
    }
  }

  /** +streak once in a month when the member also earned points the month before. */
  private async maybeStreak(userId: string, at: Date): Promise<void> {
    const start = monthStart(at);
    const previous = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 1));
    const earnedBefore = await this.db.pointsEntry.count({
      where: {
        userId,
        rule: { in: EARNING_RULES },
        points: { gt: 0 },
        createdAt: { gte: previous, lt: start },
      },
    });
    if (earnedBefore === 0) return;
    const value = (await this.ruleValues()).MONTHLY_STREAK;
    await this.award({
      userId,
      rule: 'MONTHLY_STREAK',
      points: value,
      key: `MONTHLY_STREAK:${userId}:${monthKey(at)}`,
      at,
    });
  }

  async total(userId: string, since?: Date): Promise<number> {
    const sum = await this.db.pointsEntry.aggregate({
      where: { userId, ...(since ? { createdAt: { gte: since } } : {}) },
      _sum: { points: true },
    });
    return sum._sum.points ?? 0;
  }

  private async sums(userIds: string[] | null, since: Date | null): Promise<Map<string, number>> {
    const groups = await this.db.pointsEntry.groupBy({
      by: ['userId'],
      where: {
        ...(userIds ? { userId: { in: userIds } } : {}),
        ...(since ? { createdAt: { gte: since } } : {}),
      },
      _sum: { points: true },
    });
    return new Map(groups.map((g) => [g.userId, g._sum.points ?? 0]));
  }

  async summaries(userIds: string[]): Promise<Map<string, PointsSummary>> {
    const ids = [...new Set(userIds)];
    const result = new Map<string, PointsSummary>();
    if (ids.length === 0) return result;
    const [totals, monthly, thresholds] = await Promise.all([
      this.sums(ids, null),
      this.sums(ids, monthStart(new Date())),
      this.thresholds(),
    ]);
    for (const id of ids) {
      const points = totals.get(id) ?? 0;
      result.set(id, {
        points,
        monthlyPoints: monthly.get(id) ?? 0,
        level: levelFor(points, thresholds),
      });
    }
    return result;
  }

  /** Achievement badges from the entries that were not reversed. */
  async achievements(userId: string): Promise<Achievement[]> {
    const counts = await this.db.pointsEntry.groupBy({
      by: ['rule'],
      where: { userId, points: { gt: 0 }, reversedBy: null },
      _count: { _all: true },
    });
    const count = (rule: PointRule) => counts.find((c) => c.rule === rule)?._count._all ?? 0;
    const result: Achievement[] = [];
    if (count('INTRO_GIVEN') >= 1) result.push('FIRST_INTRO');
    if (count('INTRO_GIVEN') >= 10) result.push('CONNECTOR');
    if (count('BUSINESS_CLOSED') >= 1) result.push('DEAL_MAKER');
    if (count('TESTIMONIAL_RECEIVED') >= 3) result.push('TRUSTED');
    // Two streak bonuses in a row cover three active months.
    if (count('MONTHLY_STREAK') >= 2) result.push('CONSISTENT');
    return result;
  }

  async mine(userId: string): Promise<MyPoints> {
    const [summary, thresholds, achievements, byRule, values, profile] = await Promise.all([
      this.summaries([userId]).then((m) => m.get(userId)!),
      this.thresholds(),
      this.achievements(userId),
      this.db.pointsEntry.groupBy({ by: ['rule'], where: { userId }, _sum: { points: true } }),
      this.ruleValues(),
      this.users.profiles([userId]).then((m) => m.get(userId)),
    ]);
    const next = LEVELS.slice(LEVELS.indexOf(summary.level) + 1)[0];
    let rankInCity: number | null = null;
    if (profile?.cityId && summary.points > 0) {
      const neighbours = await this.users.activeMemberIdsInCity(profile.cityId, MAX_RANKED_IN_CITY);
      const totals = await this.sums(neighbours, null);
      rankInCity = 1 + [...totals.values()].filter((points) => points > summary.points).length;
    }
    return {
      ...summary,
      nextLevel: next ? { level: next, points: thresholds[next] } : null,
      achievements,
      rankInCity,
      byRule: byRule
        .map((row) => ({ rule: row.rule as PointRule, points: row._sum.points ?? 0 }))
        .filter((row) => row.points !== 0),
      rules: Object.entries(values).map(([rule, points]) => ({ rule: rule as PointRule, points })),
    };
  }

  async history(userId: string, query: PageQueryDto): Promise<Paginated<PointsEntryView>> {
    const where = { userId };
    const [rows, total] = await Promise.all([
      this.db.pointsEntry.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: entrySelect,
      }),
      this.db.pointsEntry.count({ where }),
    ]);
    return { items: await this.toViews(rows), page: query.page, pageSize: query.pageSize, total };
  }

  /** Admin view of the ledger, optionally for one member. */
  async entries(
    query: PageQueryDto & { userId?: string },
  ): Promise<Paginated<PointsEntryView & { userId: string; member: string }>> {
    const where = query.userId ? { userId: query.userId } : {};
    const [rows, total] = await Promise.all([
      this.db.pointsEntry.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: { ...entrySelect, userId: true },
      }),
      this.db.pointsEntry.count({ where }),
    ]);
    const [views, people] = await Promise.all([
      this.toViews(rows),
      this.directory.summaries(rows.map((row) => row.userId)),
    ]);
    return {
      items: views.map((view, i) => ({
        ...view,
        userId: rows[i]!.userId,
        member: people.get(rows[i]!.userId)?.name ?? 'Former member',
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  /** Admin: adds or removes points with a reason (an upheld spam report or a correction). */
  async adjust(
    input: {
      userId: string;
      points?: number;
      rule: 'ADMIN_ADJUSTMENT' | 'SPAM_REPORT_UPHELD';
      note: string;
    },
    actorUserId: string,
    meta: RequestMeta,
  ): Promise<PointsSummary> {
    const target = (await this.users.profiles([input.userId])).get(input.userId);
    if (!target) throw new ApiError(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND', 'Member not found');
    const points =
      input.rule === 'SPAM_REPORT_UPHELD'
        ? (await this.ruleValues()).SPAM_REPORT_UPHELD
        : (input.points ?? 0);
    if (points === 0) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'POINTS_REQUIRED',
        'Enter the points to add or remove',
      );
    }
    const key = `${input.rule}:${input.userId}:${Date.now()}:${actorUserId}`;
    await this.award({
      userId: input.userId,
      rule: input.rule,
      points,
      key,
      note: input.note,
      createdById: actorUserId,
    });
    await this.audit.record({
      actorUserId,
      action: 'points.adjusted',
      entityType: 'user',
      entityId: input.userId,
      metadata: { rule: input.rule, points, note: input.note },
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    });
    return (await this.summaries([input.userId])).get(input.userId)!;
  }

  /** Admin: cancels an entry with an opposite entry. An entry can be reversed once. */
  async reverse(entryId: string, note: string, actorUserId: string, meta: RequestMeta) {
    const entry = await this.db.pointsEntry.findUnique({
      where: { id: entryId },
      select: {
        id: true,
        userId: true,
        points: true,
        rule: true,
        reversalOfId: true,
        reversedBy: { select: { id: true } },
      },
    });
    if (!entry) throw new ApiError(HttpStatus.NOT_FOUND, 'ENTRY_NOT_FOUND', 'Entry not found');
    if (entry.reversedBy || entry.reversalOfId || entry.points === 0) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'ENTRY_NOT_REVERSIBLE',
        'This entry cannot be reversed',
      );
    }
    try {
      await this.db.pointsEntry.create({
        data: {
          userId: entry.userId,
          rule: 'REVERSAL',
          points: -entry.points,
          idempotencyKey: `REVERSAL:${entry.id}`,
          reversalOfId: entry.id,
          note,
          createdById: actorUserId,
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiError(
          HttpStatus.CONFLICT,
          'ENTRY_NOT_REVERSIBLE',
          'This entry was already reversed',
        );
      }
      throw error;
    }
    await this.audit.record({
      actorUserId,
      action: 'points.reversed',
      entityType: 'points_entry',
      entityId: entry.id,
      metadata: { userId: entry.userId, rule: entry.rule, points: entry.points, note },
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    });
    return (await this.summaries([entry.userId])).get(entry.userId)!;
  }

  /** Top 10 by points; members who opted out of leaderboards are never listed. */
  async leaderboard(query: LeaderboardQuery): Promise<LeaderboardEntry[]> {
    const since = query.period === 'month' ? monthStart(new Date()) : null;
    const groups = await this.db.pointsEntry.groupBy({
      by: ['userId'],
      where: since ? { createdAt: { gte: since } } : {},
      _sum: { points: true },
      orderBy: { _sum: { points: 'desc' } },
      take: CANDIDATE_POOL,
    });
    let ids = groups.filter((g) => (g._sum.points ?? 0) > 0).map((g) => g.userId);
    if (query.groupId) {
      const members = new Set(await this.masterData.verifiedMembersOf(query.groupId));
      ids = ids.filter((id) => members.has(id));
    }
    const profiles = await this.users.profiles(ids);
    const ranked = ids
      .filter((id) => {
        const profile = profiles.get(id);
        if (!profile?.active || profile.leaderboardOptOut) return false;
        return !query.cityId || profile.cityId === query.cityId;
      })
      .slice(0, TOP);
    const points = new Map(groups.map((g) => [g.userId, g._sum.points ?? 0]));
    const [people, summaries] = await Promise.all([
      this.directory.summaries(ranked),
      this.summaries(ranked),
    ]);
    return ranked.map((userId, index) => ({
      rank: index + 1,
      person: people.get(userId) ?? {
        userId,
        name: 'Member',
        designation: null,
        companyName: null,
        cityName: null,
        photoUrl: null,
      },
      points: points.get(userId) ?? 0,
      level: summaries.get(userId)?.level ?? 'BRONZE',
    }));
  }

  async exportFor(userId: string) {
    const rows = await this.db.pointsEntry.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: entrySelect,
    });
    return { total: await this.total(userId), history: await this.toViews(rows) };
  }

  private async toViews(rows: EntryRow[]): Promise<PointsEntryView[]> {
    const people = await this.directory.summaries(
      rows.map((row) => row.counterpartId).filter((id): id is string => Boolean(id)),
    );
    return rows.map((row) => ({
      id: row.id,
      rule: (POINT_RULES as readonly string[]).includes(row.rule)
        ? (row.rule as PointRule)
        : 'ADMIN_ADJUSTMENT',
      points: row.points,
      note: row.note,
      counterpart: row.counterpartId ? (people.get(row.counterpartId) ?? null) : null,
      reversed: row.reversedBy !== null,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  logRebuild(added: number): void {
    if (added > 0) this.logger.log(`Points ledger rebuilt: ${added} entries added`);
  }
}

const entrySelect = {
  id: true,
  rule: true,
  points: true,
  note: true,
  counterpartId: true,
  createdAt: true,
  reversedBy: { select: { id: true } },
} as const;

type EntryRow = {
  id: string;
  rule: string;
  points: number;
  note: string | null;
  counterpartId: string | null;
  createdAt: Date;
  reversedBy: { id: string } | null;
};
