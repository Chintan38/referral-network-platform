import { Inject, Injectable, Logger } from '@nestjs/common';
import { MASTER_DATA, type MasterDataReader } from '../../contracts/index.js';
import {
  EventBus,
  PRISMA,
  QUEUES,
  QueueService,
  SettingsService,
  UsersService,
  type Db,
} from '../../core/index.js';
import { networkSettings } from './network.manifest.js';
import { NetworkNotifier } from './network.notifier.js';
import { describePerson, describeTarget, NetworkViews } from './network.views.js';
import { scoreMatch } from './scoring.js';

export const MATCH_ASK_JOB = 'network.match-ask';
export const MATCH_CONNECTION_JOB = 'network.match-connection';

/** Connections examined per search; more than enough for one company and department. */
const MAX_CONNECTIONS_SCANNED = 5000;
/** Open asks re-checked when one connection is added. */
const MAX_ASKS_PER_CONNECTION = 100;
const SUCCESSFUL_OUTCOMES = ['INTRO_DONE', 'BUSINESS_CLOSED'] as const;

/** A company, a business category or both; optionally a city, department and minimum level. */
export interface MatchTarget {
  companyId: string | null;
  categoryId: string | null;
  cityId: string | null;
  departmentId: string | null;
  minSeniorityLevelId: string | null;
}

export interface Candidate {
  holderId: string;
  connectionId: string;
  score: number;
}

interface LiveAsk {
  id: string;
  askerId: string;
  companyId: string | null;
  categoryId: string | null;
  cityId: string | null;
  departmentId: string | null;
  minSeniorityLevelId: string | null;
  purpose: string;
  boostedUntil?: Date | null;
}

interface HolderStats {
  successfulIntroductions: number;
  responded: number;
  requested: number;
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'P2002';
}

/**
 * The matching engine. For an ask it finds connections at the same company (or any company
 * merged into it) and/or in the same business category, in the requested city and department,
 * at or above the requested level. Each holder
 * is scored on exactness, relationship, past successful introductions, response rate and
 * activity; the best holders are asked to help. Runs in the BullMQ `matching` queue.
 */
@Injectable()
export class MatchingService {
  private readonly logger = new Logger(MatchingService.name);

  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(MASTER_DATA) private readonly masterData: MasterDataReader,
    private readonly users: UsersService,
    private readonly settings: SettingsService,
    private readonly events: EventBus,
    private readonly queues: QueueService,
    private readonly notifier: NetworkNotifier,
    private readonly views: NetworkViews,
  ) {
    queues.registerProcessor<{ askId: string }>(QUEUES.matching, MATCH_ASK_JOB, async (job) =>
      this.runForAsk(job.data.askId),
    );
    queues.registerProcessor<{ connectionId: string }>(
      QUEUES.matching,
      MATCH_CONNECTION_JOB,
      async (job) => this.runForConnection(job.data.connectionId),
    );
  }

  async enqueueAsk(askId: string): Promise<void> {
    await this.queues.add(
      QUEUES.matching,
      MATCH_ASK_JOB,
      { askId },
      { attempts: 5, backoff: { type: 'exponential', delay: 2_000 } },
    );
  }

  async enqueueConnection(connectionId: string): Promise<void> {
    await this.queues.add(
      QUEUES.matching,
      MATCH_CONNECTION_JOB,
      { connectionId },
      { attempts: 5, backoff: { type: 'exponential', delay: 2_000 } },
    );
  }

  /** Best connection of each eligible holder, highest score first. */
  async candidates(
    target: MatchTarget,
    excludeUserId: string | null,
    limit: number,
  ): Promise<Candidate[]> {
    if (!target.companyId && !target.categoryId) return [];
    const [family, lookups] = await Promise.all([
      target.companyId ? this.masterData.companyFamily(target.companyId) : null,
      this.masterData.lookups(),
    ]);
    const ranks = new Map(lookups.seniorityLevels.map((level) => [level.id, level.rank]));
    const minRank = target.minSeniorityLevelId
      ? (ranks.get(target.minSeniorityLevelId) ?? null)
      : null;
    const allowedLevels =
      minRank === null
        ? null
        : lookups.seniorityLevels.filter((level) => level.rank >= minRank).map((level) => level.id);

    const rows = await this.db.connection.findMany({
      where: {
        ...(family ? { companyId: { in: family } } : {}),
        ...(target.categoryId ? { categoryId: target.categoryId } : {}),
        ...(target.cityId ? { cityId: target.cityId } : {}),
        visibility: 'MATCHING',
        ...(excludeUserId ? { ownerId: { not: excludeUserId } } : {}),
        ...(target.departmentId ? { departmentId: target.departmentId } : {}),
        ...(allowedLevels ? { seniorityLevelId: { in: allowedLevels } } : {}),
      },
      select: {
        id: true,
        ownerId: true,
        seniorityLevelId: true,
        relationshipStrength: true,
        yearsKnown: true,
      },
      take: MAX_CONNECTIONS_SCANNED,
    });
    if (rows.length === 0) return [];

    const ownerIds = [...new Set(rows.map((row) => row.ownerId))];
    const [profiles, stats] = await Promise.all([
      this.users.profiles(ownerIds),
      this.holderStats(ownerIds),
    ]);
    const now = Date.now();
    const best = new Map<string, Candidate>();
    for (const row of rows) {
      const profile = profiles.get(row.ownerId);
      if (!profile?.active) continue;
      const holder = stats.get(row.ownerId);
      const score = scoreMatch({
        askHasDepartment: Boolean(target.departmentId),
        minRank,
        rank: row.seniorityLevelId ? (ranks.get(row.seniorityLevelId) ?? 0) : 0,
        relationshipStrength: row.relationshipStrength,
        yearsKnown: row.yearsKnown,
        successfulIntroductions: holder?.successfulIntroductions ?? 0,
        responded: holder?.responded ?? 0,
        requested: holder?.requested ?? 0,
        daysSinceLogin: profile.lastLoginAt
          ? (now - profile.lastLoginAt.getTime()) / 86_400_000
          : null,
      });
      const previous = best.get(row.ownerId);
      if (!previous || score > previous.score) {
        best.set(row.ownerId, { holderId: row.ownerId, connectionId: row.id, score });
      }
    }
    return [...best.values()]
      .sort((a, b) => b.score - a.score || a.holderId.localeCompare(b.holderId))
      .slice(0, limit);
  }

  private async holderStats(holderIds: string[]): Promise<Map<string, HolderStats>> {
    const [answered, successes] = await Promise.all([
      this.db.askMatch.groupBy({
        by: ['holderId', 'status'],
        where: { holderId: { in: holderIds }, status: { in: ['ACCEPTED', 'DECLINED', 'EXPIRED'] } },
        _count: { _all: true },
      }),
      this.db.introduction.groupBy({
        by: ['holderId'],
        where: {
          holderId: { in: holderIds },
          OR: [
            { holderOutcome: { in: [...SUCCESSFUL_OUTCOMES] } },
            { askerOutcome: { in: [...SUCCESSFUL_OUTCOMES] } },
          ],
        },
        _count: { _all: true },
      }),
    ]);
    const stats = new Map<string, HolderStats>();
    const get = (holderId: string) => {
      const entry = stats.get(holderId) ?? {
        successfulIntroductions: 0,
        responded: 0,
        requested: 0,
      };
      stats.set(holderId, entry);
      return entry;
    };
    for (const row of answered) {
      const entry = get(row.holderId);
      entry.requested += row._count._all;
      if (row.status !== 'EXPIRED') entry.responded += row._count._all;
    }
    for (const row of successes) get(row.holderId).successfulIntroductions = row._count._all;
    return stats;
  }

  /**
   * Asks the best new holders to help with an ask, up to the per-ask limit. Idempotent: a
   * holder is matched to an ask at most once (unique ask_id + holder_id).
   */
  async runForAsk(askId: string): Promise<{ created: number }> {
    const ask = await this.liveAsk(askId);
    if (!ask) return { created: 0 };
    const boosted = Boolean(ask.boostedUntil && ask.boostedUntil > new Date());
    const maxHolders =
      (await this.settings.getNumber(networkSettings.maxHoldersPerAsk)) *
      (boosted ? await this.settings.getNumber(networkSettings.boostReach) : 1);
    const existing = await this.db.askMatch.findMany({
      where: { askId, deletedAt: undefined },
      select: { holderId: true },
    });
    const room = maxHolders - existing.length;
    if (room <= 0) return { created: 0 };
    const already = new Set(existing.map((m) => m.holderId));
    const candidates = (
      await this.candidates(
        {
          companyId: ask.companyId,
          categoryId: ask.categoryId,
          cityId: ask.cityId,
          departmentId: ask.departmentId,
          minSeniorityLevelId: ask.minSeniorityLevelId,
        },
        ask.askerId,
        maxHolders + existing.length,
      )
    )
      .filter((candidate) => !already.has(candidate.holderId))
      .slice(0, room);
    return { created: await this.offer(ask, candidates, existing.length) };
  }

  /**
   * Sends an ask to one chosen holder through one of their connections (a request from the
   * Browse page). The holder answers it like any other request.
   */
  async offerToHolder(askId: string, holderId: string, connectionId: string): Promise<number> {
    const ask = await this.liveAsk(askId);
    if (!ask) return 0;
    return this.offer(ask, [{ holderId, connectionId, score: 1 }], 0);
  }

  private async liveAsk(askId: string): Promise<LiveAsk | null> {
    const ask = await this.db.ask.findUnique({
      where: { id: askId },
      select: {
        id: true,
        askerId: true,
        companyId: true,
        categoryId: true,
        cityId: true,
        departmentId: true,
        minSeniorityLevelId: true,
        purpose: true,
        status: true,
        expiresAt: true,
        boostedUntil: true,
      },
    });
    if (!ask || !['OPEN', 'MATCHED'].includes(ask.status) || ask.expiresAt <= new Date()) {
      return null;
    }
    return ask;
  }

  /** Creates the requests, marks the ask matched and notifies holders and the asker. */
  private async offer(ask: LiveAsk, candidates: Candidate[], previous: number): Promise<number> {
    const askId = ask.id;
    const created: Array<{ matchId: string; holderId: string }> = [];
    for (const candidate of candidates) {
      try {
        const match = await this.db.$transaction(async (tx) => {
          const row = await tx.askMatch.create({
            data: {
              askId,
              connectionId: candidate.connectionId,
              holderId: candidate.holderId,
              score: candidate.score,
              notifiedAt: new Date(),
            },
            select: { id: true },
          });
          await this.events.publish(
            tx,
            'intro.requested',
            { askId, matchId: row.id, holderId: candidate.holderId, askerId: ask.askerId },
            { aggregateType: 'ask', aggregateId: askId },
          );
          return row;
        });
        created.push({ matchId: match.id, holderId: candidate.holderId });
      } catch (error) {
        if (isUniqueViolation(error)) continue;
        throw error;
      }
    }
    if (created.length === 0) return 0;

    await this.db.$transaction(async (tx) => {
      await tx.ask.update({
        where: { id: askId },
        data: { status: 'MATCHED', lastMatchedAt: new Date() },
      });
      await this.events.publish(
        tx,
        'ask.matched',
        {
          askId,
          newMatches: created.length,
          askerId: ask.askerId,
          holderIds: created.map((c) => c.holderId),
        },
        { aggregateType: 'ask', aggregateId: askId },
      );
    });

    const ctx = await this.views.context([ask.companyId], [ask.askerId]);
    const target = describeTarget(
      this.views.target(ctx, {
        companyId: ask.companyId,
        categoryId: ask.categoryId,
        cityId: ask.cityId,
        departmentId: ask.departmentId,
        seniorityLevelId: ask.minSeniorityLevelId,
      }),
    );
    const askerName = describePerson(this.views.person(ctx, ask.askerId));
    for (const match of created) {
      await this.notifier.notify({
        userId: match.holderId,
        templateKey: 'network.match_request',
        channels: ['IN_APP', 'EMAIL'],
        variables: { askerName, target, purpose: ask.purpose },
        path: '/requests',
        dedupeKey: `match-request-${match.matchId}`,
      });
    }
    await this.notifier.notify({
      userId: ask.askerId,
      templateKey: 'network.ask_matched',
      channels: ['IN_APP'],
      variables: { count: created.length, target },
      path: `/my-asks/${askId}`,
      dedupeKey: `ask-matched-${askId}-${previous}`,
    });
    this.logger.debug(`Ask ${askId}: ${created.length} new matches`);
    return created.length;
  }

  /** A new or changed connection may answer asks that were waiting for a match. */
  async runForConnection(connectionId: string): Promise<{ asks: number }> {
    const connection = await this.db.connection.findUnique({
      where: { id: connectionId },
      select: {
        ownerId: true,
        companyId: true,
        departmentId: true,
        seniorityLevelId: true,
        categoryId: true,
        cityId: true,
        visibility: true,
      },
    });
    if (!connection || connection.visibility !== 'MATCHING') return { asks: 0 };
    const live = await this.masterData.resolveCompany(connection.companyId);
    if (!live) return { asks: 0 };
    const [family, lookups] = await Promise.all([
      this.masterData.companyFamily(live.id),
      this.masterData.lookups(),
    ]);
    const ranks = new Map(lookups.seniorityLevels.map((level) => [level.id, level.rank]));
    const rank = connection.seniorityLevelId ? (ranks.get(connection.seniorityLevelId) ?? 0) : 0;
    // An ask leaves a field empty to accept anything; a filled field must equal the connection.
    const sameOrAny = <K extends 'categoryId' | 'cityId' | 'departmentId'>(
      field: K,
      value: string | null,
    ) => ({ OR: [{ [field]: null }, ...(value ? [{ [field]: value }] : [])] });
    const asks = await this.db.ask.findMany({
      where: {
        status: { in: ['OPEN', 'MATCHED'] },
        expiresAt: { gt: new Date() },
        askerId: { not: connection.ownerId },
        matches: { none: { holderId: connection.ownerId } },
        AND: [
          { OR: [{ companyId: { in: family } }, { companyId: null }] },
          sameOrAny('categoryId', connection.categoryId),
          sameOrAny('cityId', connection.cityId),
          sameOrAny('departmentId', connection.departmentId),
        ],
      },
      orderBy: { createdAt: 'asc' },
      take: MAX_ASKS_PER_CONNECTION,
      select: { id: true, minSeniorityLevelId: true },
    });
    let checked = 0;
    for (const ask of asks) {
      const minRank = ask.minSeniorityLevelId ? (ranks.get(ask.minSeniorityLevelId) ?? 0) : 0;
      if (rank < minRank) continue;
      await this.runForAsk(ask.id);
      checked += 1;
    }
    return { asks: checked };
  }
}
