import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type {
  IntroductionView,
  MatchRequestView,
  MatchStatus,
  MessageView,
  Outcome,
  OutcomeView,
  Urgency,
} from '@rnp/shared';
import {
  ApiError,
  EventBus,
  PRISMA,
  RateLimiter,
  SettingsService,
  type Db,
} from '../../core/index.js';
import { networkSettings } from './network.manifest.js';
import { NetworkNotifier } from './network.notifier.js';
import {
  describePerson,
  describeTarget,
  NetworkViews,
  type TargetIds,
  type ViewContext,
} from './network.views.js';

const MESSAGE_PAGE = 200;
/** Chat notifications are grouped: at most one per chat per window. */
const MESSAGE_NOTIFY_WINDOW_MS = 10 * 60_000;

const introductionSelect = {
  id: true,
  askId: true,
  askerId: true,
  holderId: true,
  status: true,
  askerOutcome: true,
  askerDealValue: true,
  askerFeedback: true,
  askerOutcomeAt: true,
  holderOutcome: true,
  holderDealValue: true,
  holderFeedback: true,
  holderOutcomeAt: true,
  lastMessageAt: true,
  closedAt: true,
  createdAt: true,
  ask: {
    select: {
      purpose: true,
      companyId: true,
      categoryId: true,
      cityId: true,
      departmentId: true,
      minSeniorityLevelId: true,
    },
  },
} as const;

type IntroductionRow = {
  id: string;
  askId: string;
  askerId: string;
  holderId: string;
  status: 'ACTIVE' | 'CLOSED';
  askerOutcome: Outcome | null;
  askerDealValue: number | null;
  askerFeedback: string | null;
  askerOutcomeAt: Date | null;
  holderOutcome: Outcome | null;
  holderDealValue: number | null;
  holderFeedback: string | null;
  holderOutcomeAt: Date | null;
  lastMessageAt: Date | null;
  closedAt: Date | null;
  createdAt: Date;
  ask: {
    purpose: string;
    companyId: string | null;
    categoryId: string | null;
    cityId: string | null;
    departmentId: string | null;
    minSeniorityLevelId: string | null;
  };
};

function outcomeOf(
  outcome: Outcome | null,
  dealValue: number | null,
  feedback: string | null,
  at: Date | null,
): OutcomeView | null {
  if (!outcome || !at) return null;
  return { outcome, dealValue, feedback, markedAt: at.toISOString() };
}

/**
 * The holder's side of matching (requests, accept, decline) and everything after an accept:
 * the introduction, its chat and both outcomes. Only the two participants can see an
 * introduction; the holder's contact details never appear anywhere.
 */
@Injectable()
export class IntroductionsService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly events: EventBus,
    private readonly settings: SettingsService,
    private readonly rateLimiter: RateLimiter,
    private readonly notifier: NetworkNotifier,
    private readonly views: NetworkViews,
  ) {}

  async areConnected(userA: string, userB: string): Promise<boolean> {
    const count = await this.db.introduction.count({
      where: {
        OR: [
          { askerId: userA, holderId: userB },
          { askerId: userB, holderId: userA },
        ],
      },
    });
    return count > 0;
  }

  /** Requests to the holder, pending first. */
  async incoming(holderId: string, status?: MatchStatus): Promise<MatchRequestView[]> {
    const rows = await this.db.askMatch.findMany({
      where: { holderId, ...(status ? { status } : {}) },
      orderBy: [{ createdAt: 'desc' }],
      take: 200,
      select: {
        id: true,
        status: true,
        createdAt: true,
        respondedAt: true,
        introduction: { select: { id: true } },
        connection: {
          select: {
            id: true,
            companyId: true,
            departmentId: true,
            seniorityLevelId: true,
            cityId: true,
            categoryId: true,
          },
        },
        ask: {
          select: {
            id: true,
            askerId: true,
            companyId: true,
            categoryId: true,
            cityId: true,
            departmentId: true,
            minSeniorityLevelId: true,
            purpose: true,
            urgency: true,
            expiresAt: true,
            status: true,
            boostedUntil: true,
          },
        },
      },
    });
    const now = new Date();
    const ctx = await this.views.context(
      rows.flatMap((row) => [row.ask.companyId, row.connection.companyId]),
      rows.map((row) => row.ask.askerId),
    );
    const order: Record<MatchStatus, number> = {
      PENDING: 0,
      ACCEPTED: 1,
      DECLINED: 2,
      EXPIRED: 3,
      WITHDRAWN: 4,
    };
    return rows
      .map((row) => ({
        id: row.id,
        status: row.status,
        createdAt: row.createdAt.toISOString(),
        respondedAt: row.respondedAt?.toISOString() ?? null,
        introductionId: row.introduction?.id ?? null,
        ask: {
          id: row.ask.id,
          ...this.views.target(ctx, {
            companyId: row.ask.companyId,
            categoryId: row.ask.categoryId,
            cityId: row.ask.cityId,
            departmentId: row.ask.departmentId,
            seniorityLevelId: row.ask.minSeniorityLevelId,
          }),
          purpose: row.ask.purpose,
          urgency: row.ask.urgency as Urgency,
          expiresAt: row.ask.expiresAt.toISOString(),
          status: row.ask.status,
          boosted: Boolean(row.ask.boostedUntil && row.ask.boostedUntil > now),
        },
        asker: this.views.person(ctx, row.ask.askerId),
        connection: this.connectionTarget(ctx, row.connection),
      }))
      .sort(
        (a, b) =>
          order[a.status] - order[b.status] || Number(b.ask.boosted) - Number(a.ask.boosted),
      );
  }

  private connectionTarget(
    ctx: ViewContext,
    connection: TargetIds & { id: string; companyId: string },
  ): MatchRequestView['connection'] {
    const target = this.views.target(ctx, connection);
    return {
      id: connection.id,
      ...target,
      company: target.company ?? { id: connection.companyId, name: 'Unknown company' },
    };
  }

  /** The holder agrees to help: creates the introduction and opens the chat. */
  async accept(holderId: string, matchId: string): Promise<IntroductionView> {
    const match = await this.db.askMatch.findFirst({
      where: { id: matchId, holderId },
      select: {
        id: true,
        status: true,
        ask: {
          select: {
            id: true,
            askerId: true,
            status: true,
            expiresAt: true,
            companyId: true,
            categoryId: true,
            cityId: true,
            departmentId: true,
            minSeniorityLevelId: true,
          },
        },
      },
    });
    if (!match) throw new ApiError(HttpStatus.NOT_FOUND, 'MATCH_NOT_FOUND', 'Request not found');
    if (match.status !== 'PENDING') {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'MATCH_NOT_PENDING',
        'This request was already answered',
      );
    }
    const ask = match.ask;
    if (!['OPEN', 'MATCHED'].includes(ask.status) || ask.expiresAt <= new Date()) {
      throw new ApiError(HttpStatus.CONFLICT, 'ASK_NOT_OPEN', 'This ask is no longer open');
    }
    const introductionId = await this.db.$transaction(async (tx) => {
      // The status condition makes concurrent accept/decline calls safe.
      const updated = await tx.askMatch.updateMany({
        where: { id: matchId, status: 'PENDING' },
        data: { status: 'ACCEPTED', respondedAt: new Date() },
      });
      if (updated.count === 0) {
        throw new ApiError(
          HttpStatus.CONFLICT,
          'MATCH_NOT_PENDING',
          'This request was already answered',
        );
      }
      const intro = await tx.introduction.create({
        data: { askId: ask.id, matchId, askerId: ask.askerId, holderId },
        select: { id: true },
      });
      await this.events.publish(
        tx,
        'intro.accepted',
        { askId: ask.id, matchId, introductionId: intro.id, askerId: ask.askerId, holderId },
        { actorUserId: holderId, aggregateType: 'introduction', aggregateId: intro.id },
      );
      return intro.id;
    });

    const ctx = await this.views.context([ask.companyId], [holderId]);
    await this.notifier.notify({
      userId: ask.askerId,
      templateKey: 'network.intro_accepted',
      channels: ['IN_APP', 'EMAIL'],
      variables: {
        holderName: describePerson(this.views.person(ctx, holderId)),
        target: describeTarget(
          this.views.target(ctx, {
            companyId: ask.companyId,
            categoryId: ask.categoryId,
            cityId: ask.cityId,
            departmentId: ask.departmentId,
            seniorityLevelId: ask.minSeniorityLevelId,
          }),
        ),
      },
      path: `/chats/${introductionId}`,
      dedupeKey: `intro-accepted-${introductionId}`,
    });
    return this.get(holderId, introductionId);
  }

  /** The holder declines. The asker is never told who declined. */
  async decline(holderId: string, matchId: string, reason: string | null): Promise<void> {
    const match = await this.db.askMatch.findFirst({
      where: { id: matchId, holderId },
      select: { askId: true, ask: { select: { askerId: true } } },
    });
    if (!match) throw new ApiError(HttpStatus.NOT_FOUND, 'MATCH_NOT_FOUND', 'Request not found');
    await this.db.$transaction(async (tx) => {
      const updated = await tx.askMatch.updateMany({
        where: { id: matchId, status: 'PENDING' },
        data: { status: 'DECLINED', respondedAt: new Date(), declineReason: reason },
      });
      if (updated.count === 0) {
        throw new ApiError(
          HttpStatus.CONFLICT,
          'MATCH_NOT_PENDING',
          'This request was already answered',
        );
      }
      await this.events.publish(
        tx,
        'intro.declined',
        { askId: match.askId, matchId, holderId, askerId: match.ask.askerId },
        { actorUserId: holderId, aggregateType: 'ask', aggregateId: match.askId },
      );
    });
  }

  async list(userId: string): Promise<IntroductionView[]> {
    const rows = (await this.db.introduction.findMany({
      where: { OR: [{ askerId: userId }, { holderId: userId }] },
      orderBy: [{ lastMessageAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
      take: 200,
      select: introductionSelect,
    })) as IntroductionRow[];
    return this.toViews(userId, rows);
  }

  /** Introductions of one ask, for its asker. */
  async forAsk(askerId: string, askId: string): Promise<IntroductionView[]> {
    const rows = (await this.db.introduction.findMany({
      where: { askId, askerId },
      orderBy: { createdAt: 'asc' },
      select: introductionSelect,
    })) as IntroductionRow[];
    return this.toViews(askerId, rows);
  }

  async get(userId: string, id: string): Promise<IntroductionView> {
    const row = await this.participantRow(userId, id);
    const [view] = await this.toViews(userId, [row]);
    return view!;
  }

  async messages(userId: string, id: string, after?: string): Promise<MessageView[]> {
    await this.participantRow(userId, id);
    const rows = await this.db.message.findMany({
      where: { introductionId: id, ...(after ? { createdAt: { gt: new Date(after) } } : {}) },
      orderBy: { createdAt: after ? 'asc' : 'desc' },
      take: MESSAGE_PAGE,
      select: { id: true, senderId: true, body: true, createdAt: true, readAt: true },
    });
    if (!after) rows.reverse();
    return rows.map((row) => ({
      id: row.id,
      body: row.body,
      mine: row.senderId === userId,
      createdAt: row.createdAt.toISOString(),
      readAt: row.readAt?.toISOString() ?? null,
    }));
  }

  async send(userId: string, id: string, body: string): Promise<MessageView> {
    const row = await this.participantRow(userId, id);
    if (row.status !== 'ACTIVE') {
      throw new ApiError(HttpStatus.CONFLICT, 'INTRODUCTION_CLOSED', 'This chat is closed');
    }
    const limit = await this.settings.getNumber(networkSettings.messagesPerMinute);
    const check = await this.rateLimiter.consume(`chat:${userId}`, limit, 60);
    if (!check.allowed) {
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'RATE_LIMITED',
        'You are sending messages too fast',
        {
          retryAfterSeconds: check.retryAfterSeconds,
        },
      );
    }
    const recipientId = row.askerId === userId ? row.holderId : row.askerId;
    const message = await this.db.$transaction(async (tx) => {
      const previous = await tx.message.findFirst({
        where: { introductionId: id },
        orderBy: { createdAt: 'desc' },
        select: { senderId: true, createdAt: true },
      });
      const created = await tx.message.create({
        data: { introductionId: id, senderId: userId, body },
        select: { id: true, body: true, createdAt: true },
      });
      await tx.introduction.update({ where: { id }, data: { lastMessageAt: created.createdAt } });
      await this.events.publish(
        tx,
        'message.sent',
        {
          messageId: created.id,
          introductionId: id,
          senderId: userId,
          recipientId,
          responseSeconds:
            previous && previous.senderId !== userId
              ? Math.round((created.createdAt.getTime() - previous.createdAt.getTime()) / 1000)
              : null,
        },
        { actorUserId: userId, aggregateType: 'introduction', aggregateId: id },
      );
      return created;
    });
    const ctx = await this.views.context([], [userId]);
    await this.notifier.notify({
      userId: recipientId,
      templateKey: 'network.new_message',
      channels: ['IN_APP'],
      variables: {
        senderName: this.views.person(ctx, userId).name,
        preview: body.length > 140 ? `${body.slice(0, 137)}...` : body,
      },
      path: `/chats/${id}`,
      dedupeKey: `chat-${id}-${recipientId}-${Math.floor(Date.now() / MESSAGE_NOTIFY_WINDOW_MS)}`,
    });
    return {
      id: message.id,
      body: message.body,
      mine: true,
      createdAt: message.createdAt.toISOString(),
      readAt: null,
    };
  }

  async markRead(userId: string, id: string): Promise<{ updated: number }> {
    await this.participantRow(userId, id);
    const result = await this.db.message.updateMany({
      where: { introductionId: id, senderId: { not: userId }, readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: result.count };
  }

  /** Each side records its outcome once; the introduction closes when both have. */
  async recordOutcome(
    userId: string,
    id: string,
    input: { outcome: Outcome; dealValue?: number; feedback?: string },
  ): Promise<IntroductionView> {
    const row = await this.participantRow(userId, id);
    const role = row.askerId === userId ? 'ASKER' : 'HOLDER';
    const already = role === 'ASKER' ? row.askerOutcome : row.holderOutcome;
    if (already) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'OUTCOME_RECORDED',
        'You already recorded the outcome',
      );
    }
    const dealValue = input.outcome === 'BUSINESS_CLOSED' ? (input.dealValue ?? null) : null;
    const now = new Date();
    const otherDone = role === 'ASKER' ? row.holderOutcome : row.askerOutcome;
    await this.db.$transaction(async (tx) => {
      await tx.introduction.update({
        where: { id },
        data: {
          ...(role === 'ASKER'
            ? {
                askerOutcome: input.outcome,
                askerDealValue: dealValue,
                askerFeedback: input.feedback ?? null,
                askerOutcomeAt: now,
              }
            : {
                holderOutcome: input.outcome,
                holderDealValue: dealValue,
                holderFeedback: input.feedback ?? null,
                holderOutcomeAt: now,
              }),
          ...(otherDone ? { status: 'CLOSED', closedAt: now } : {}),
        },
      });
      if (role === 'ASKER' && input.outcome === 'BUSINESS_CLOSED') {
        await tx.ask.updateMany({
          where: { id: row.askId, status: { in: ['OPEN', 'MATCHED'] } },
          data: { status: 'CLOSED', closedAt: now },
        });
      }
      await this.events.publish(
        tx,
        'intro.outcome_marked',
        { introductionId: id, askId: row.askId, userId, role, outcome: input.outcome, dealValue },
        { actorUserId: userId, aggregateType: 'introduction', aggregateId: id },
      );
      if (otherDone) {
        const asker = role === 'ASKER' ? { outcome: input.outcome, dealValue } : null;
        await this.events.publish(
          tx,
          'intro.confirmed',
          {
            introductionId: id,
            askId: row.askId,
            askerId: row.askerId,
            holderId: row.holderId,
            askerOutcome: asker ? asker.outcome : row.askerOutcome!,
            holderOutcome: asker ? row.holderOutcome! : input.outcome,
            dealValue: asker
              ? (dealValue ?? row.holderDealValue)
              : (row.askerDealValue ?? dealValue),
          },
          { actorUserId: userId, aggregateType: 'introduction', aggregateId: id },
        );
      }
    });
    return this.get(userId, id);
  }

  async unreadTotal(userId: string): Promise<number> {
    return this.db.message.count({
      where: {
        readAt: null,
        senderId: { not: userId },
        introduction: { OR: [{ askerId: userId }, { holderId: userId }] },
      },
    });
  }

  private async participantRow(userId: string, id: string): Promise<IntroductionRow> {
    const row = (await this.db.introduction.findFirst({
      where: { id, OR: [{ askerId: userId }, { holderId: userId }] },
      select: introductionSelect,
    })) as IntroductionRow | null;
    if (!row) {
      throw new ApiError(HttpStatus.NOT_FOUND, 'INTRODUCTION_NOT_FOUND', 'Introduction not found');
    }
    return row;
  }

  private async toViews(userId: string, rows: IntroductionRow[]): Promise<IntroductionView[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((row) => row.id);
    const [ctx, unread, lastMessages] = await Promise.all([
      this.views.context(
        rows.map((row) => row.ask.companyId),
        rows.map((row) => (row.askerId === userId ? row.holderId : row.askerId)),
      ),
      this.db.message.groupBy({
        by: ['introductionId'],
        where: { introductionId: { in: ids }, senderId: { not: userId }, readAt: null },
        _count: { _all: true },
      }),
      this.db.message.findMany({
        where: { introductionId: { in: ids } },
        orderBy: { createdAt: 'desc' },
        distinct: ['introductionId'],
        select: { introductionId: true, body: true, createdAt: true, senderId: true },
      }),
    ]);
    const unreadBy = new Map(unread.map((u) => [u.introductionId, u._count._all]));
    const lastBy = new Map(lastMessages.map((m) => [m.introductionId, m]));
    return rows.map((row) =>
      this.toView(ctx, userId, row, unreadBy.get(row.id) ?? 0, lastBy.get(row.id)),
    );
  }

  private toView(
    ctx: ViewContext,
    userId: string,
    row: IntroductionRow,
    unreadCount: number,
    last: { body: string; createdAt: Date; senderId: string } | undefined,
  ): IntroductionView {
    const isAsker = row.askerId === userId;
    const asker = outcomeOf(
      row.askerOutcome,
      row.askerDealValue,
      row.askerFeedback,
      row.askerOutcomeAt,
    );
    const holder = outcomeOf(
      row.holderOutcome,
      row.holderDealValue,
      row.holderFeedback,
      row.holderOutcomeAt,
    );
    return {
      id: row.id,
      askId: row.askId,
      role: isAsker ? 'ASKER' : 'HOLDER',
      status: row.status,
      target: this.views.target(ctx, {
        companyId: row.ask.companyId,
        categoryId: row.ask.categoryId,
        cityId: row.ask.cityId,
        departmentId: row.ask.departmentId,
        seniorityLevelId: row.ask.minSeniorityLevelId,
      }),
      purpose: row.ask.purpose,
      other: this.views.person(ctx, isAsker ? row.holderId : row.askerId),
      myOutcome: isAsker ? asker : holder,
      otherOutcome: isAsker ? holder : asker,
      unreadCount,
      lastMessage: last
        ? {
            body: last.body,
            createdAt: last.createdAt.toISOString(),
            mine: last.senderId === userId,
          }
        : null,
      createdAt: row.createdAt.toISOString(),
      closedAt: row.closedAt?.toISOString() ?? null,
    };
  }
}
