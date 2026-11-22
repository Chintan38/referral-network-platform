import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import {
  DEFAULT_URGENCY,
  type AskDetail,
  type AskStatus,
  type AskView,
  type AskVisibility,
  type MatchCounts,
  type NetworkSummary,
  type PublicAskView,
  type Urgency,
} from '@rnp/shared';
import {
  CREDITS,
  MASTER_DATA,
  PLAN_ENTITLEMENTS,
  type Credits,
  type MasterDataReader,
  type PlanEntitlements,
} from '../../contracts/index.js';
import {
  ApiError,
  EventBus,
  pageArgs,
  PRISMA,
  SettingsService,
  type Db,
  type PageQueryDto,
  type Paginated,
  type Tx,
} from '../../core/index.js';
import { IntroductionsService } from './introductions.service.js';
import { MatchingService } from './matching.service.js';
import { networkSettings } from './network.manifest.js';
import { NetworkViews, type ViewContext } from './network.views.js';

export interface AskInput {
  /** A company, a business category or both. */
  companyId?: string | null;
  categoryId?: string | null;
  cityId?: string | null;
  departmentId?: string | null;
  minSeniorityLevelId?: string | null;
  purpose: string;
  urgency?: Urgency;
  expiresInDays?: number;
  visibility?: AskVisibility;
}

export interface GiveToGet {
  required: number;
  current: number;
  canAsk: boolean;
}

const askSelect = {
  id: true,
  askerId: true,
  companyId: true,
  categoryId: true,
  cityId: true,
  departmentId: true,
  minSeniorityLevelId: true,
  purpose: true,
  urgency: true,
  visibility: true,
  status: true,
  source: true,
  expiresAt: true,
  closedAt: true,
  createdAt: true,
  boostedUntil: true,
} as const;

type AskRow = {
  id: string;
  askerId: string;
  companyId: string | null;
  categoryId: string | null;
  cityId: string | null;
  departmentId: string | null;
  minSeniorityLevelId: string | null;
  purpose: string;
  urgency: Urgency;
  visibility: AskVisibility;
  status: AskStatus;
  source: 'DIRECT' | 'MAGIC_ASK';
  expiresAt: Date;
  closedAt: Date | null;
  createdAt: Date;
  boostedUntil: Date | null;
};

const LIVE_STATUSES: AskStatus[] = ['OPEN', 'MATCHED'];

/** Asks: the give-to-get rule, posting, the asker's views, closing and the public search. */
@Injectable()
export class AsksService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(MASTER_DATA) private readonly masterData: MasterDataReader,
    private readonly settings: SettingsService,
    private readonly events: EventBus,
    private readonly matching: MatchingService,
    private readonly introductions: IntroductionsService,
    private readonly views: NetworkViews,
    private readonly moduleRef: ModuleRef,
  ) {}

  /** Plans and credits come from the optional payments module. */
  private optional<T>(token: symbol): T | null {
    try {
      return this.moduleRef.get<T>(token, { strict: false });
    } catch {
      return null;
    }
  }

  /** The plan's Asks per calendar month (India time); no limit without plans. */
  private async checkMonthlyLimit(askerId: string): Promise<void> {
    const limits = await this.optional<PlanEntitlements>(PLAN_ENTITLEMENTS)?.limitsOf(askerId);
    if (!limits || limits.asksPerMonth === null) return;
    const ist = new Date(Date.now() + 330 * 60_000);
    const monthStart = new Date(
      Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - 330 * 60_000,
    );
    const used = await this.db.ask.count({
      where: { askerId, createdAt: { gte: monthStart }, deletedAt: undefined },
    });
    if (used >= limits.asksPerMonth) {
      throw new ApiError(
        HttpStatus.FORBIDDEN,
        'PLAN_LIMIT',
        `Your plan allows ${limits.asksPerMonth} asks a month. Upgrade for more.`,
        { limit: limits.asksPerMonth, used, feature: 'asksPerMonth' },
      );
    }
  }

  /**
   * Boosts a live ask with one credit: for some days it reaches more members and is listed
   * first. Boosting again extends it. A repeated request with the same state spends once.
   */
  async boost(askerId: string, askId: string): Promise<AskView> {
    const ask = await this.db.ask.findFirst({
      where: { id: askId, askerId },
      select: { id: true, status: true, boostedUntil: true, expiresAt: true, updatedAt: true },
    });
    if (!ask) throw new ApiError(HttpStatus.NOT_FOUND, 'ASK_NOT_FOUND', 'Ask not found');
    if (!LIVE_STATUSES.includes(ask.status)) {
      throw new ApiError(HttpStatus.CONFLICT, 'ASK_NOT_LIVE', 'Only an open ask can be boosted');
    }
    const credits = this.optional<Credits>(CREDITS);
    if (!credits) {
      throw new ApiError(HttpStatus.CONFLICT, 'BOOST_UNAVAILABLE', 'Boosting is not available');
    }
    const days = await this.settings.getNumber(networkSettings.boostDays);
    const now = new Date();
    const from = ask.boostedUntil && ask.boostedUntil > now ? ask.boostedUntil : now;
    const until = new Date(Math.min(from.getTime() + days * 86_400_000, ask.expiresAt.getTime()));
    const spent = await this.db.$transaction(async (tx) => {
      const ok = await credits.spend(
        askerId,
        'BOOST',
        {
          reason: 'BOOST_ASK',
          refType: 'ask',
          refId: askId,
          // Same ask state (a double click) spends once; every boost or expiry changes it.
          key: `boost:${askId}:${ask.updatedAt.toISOString()}`,
        },
        tx,
      );
      if (!ok) return false;
      await tx.ask.update({ where: { id: askId }, data: { boostedUntil: until } });
      return true;
    });
    if (!spent) {
      throw new ApiError(
        HttpStatus.PAYMENT_REQUIRED,
        'NO_CREDITS',
        'You have no boost credits. Buy a pack or upgrade your plan.',
        {
          feature: 'credits',
        },
      );
    }
    // Reach more members now.
    await this.matching.runForAsk(askId);
    return this.view(askerId, askId);
  }

  /** Give-to-get: a member must add enough connections before asking. */
  async giveToGet(userId: string): Promise<GiveToGet> {
    const [required, current] = await Promise.all([
      this.settings.getNumber(networkSettings.minConnectionsToAsk),
      this.db.connection.count({ where: { ownerId: userId } }),
    ]);
    return { required, current, canAsk: current >= required };
  }

  /**
   * @param afterInsert runs inside the transaction that creates the ask; throwing from it
   * rolls the ask back (used to link a Magic Ask search exactly once).
   */
  async create(
    askerId: string,
    input: AskInput,
    source: 'DIRECT' | 'MAGIC_ASK' = 'DIRECT',
    afterInsert?: (tx: Tx, askId: string) => Promise<void>,
    options: { skipMatching?: boolean } = {},
  ): Promise<AskView> {
    const rule = await this.giveToGet(askerId);
    if (!rule.canAsk) {
      throw new ApiError(
        HttpStatus.FORBIDDEN,
        'GIVE_TO_GET',
        `Add at least ${rule.required} connections before posting an ask`,
        { required: rule.required, current: rule.current },
      );
    }
    await this.checkMonthlyLimit(askerId);
    const [maxOpen, open] = await Promise.all([
      this.settings.getNumber(networkSettings.maxOpenAsks),
      this.db.ask.count({ where: { askerId, status: { in: LIVE_STATUSES } } }),
    ]);
    if (open >= maxOpen) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'TOO_MANY_OPEN_ASKS',
        `You can have ${maxOpen} open asks. Close one first.`,
        { max: maxOpen },
      );
    }
    const target = await this.validTarget(input);
    const [defaultDays, maxDays] = await Promise.all([
      this.settings.getNumber(networkSettings.askExpiryDays),
      this.settings.getNumber(networkSettings.maxAskExpiryDays),
    ]);
    const days = Math.min(input.expiresInDays ?? defaultDays, maxDays);
    const ask = await this.db.$transaction(async (tx) => {
      const row = await tx.ask.create({
        data: {
          askerId,
          ...target,
          purpose: input.purpose,
          urgency: input.urgency ?? DEFAULT_URGENCY,
          visibility: input.visibility ?? 'NETWORK',
          source,
          expiresAt: new Date(Date.now() + days * 86_400_000),
        },
        select: { id: true },
      });
      if (afterInsert) await afterInsert(tx, row.id);
      await this.events.publish(
        tx,
        'ask.created',
        { askId: row.id, askerId, source },
        { actorUserId: askerId, aggregateType: 'ask', aggregateId: row.id },
      );
      return row;
    });
    if (!options.skipMatching) await this.matching.enqueueAsk(ask.id);
    return this.view(askerId, ask.id);
  }

  async listMine(askerId: string, status?: AskStatus): Promise<AskView[]> {
    const rows = (await this.db.ask.findMany({
      where: { askerId, ...(status ? { status } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: askSelect,
    })) as AskRow[];
    const [ctx, counts] = await Promise.all([
      this.views.context(rows.map((row) => row.companyId)),
      this.matchCounts(rows.map((row) => row.id)),
    ]);
    return rows.map((row) => this.toView(ctx, row, counts.get(row.id)));
  }

  async view(askerId: string, id: string): Promise<AskView> {
    const row = await this.ownRow(askerId, id);
    const [ctx, counts] = await Promise.all([
      this.views.context([row.companyId]),
      this.matchCounts([id]),
    ]);
    return this.toView(ctx, row, counts.get(id));
  }

  async detail(askerId: string, id: string): Promise<AskDetail> {
    const [ask, introductions] = await Promise.all([
      this.view(askerId, id),
      this.introductions.forAsk(askerId, id),
    ]);
    return { ...ask, introductions };
  }

  /** Closes the ask; holders who have not answered yet are told nothing more. */
  async close(askerId: string, id: string): Promise<AskView> {
    const row = await this.ownRow(askerId, id);
    if (!LIVE_STATUSES.includes(row.status)) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'ASK_NOT_OPEN',
        'This ask is already closed or expired',
      );
    }
    await this.db.$transaction(async (tx) => {
      await tx.ask.update({ where: { id }, data: { status: 'CLOSED', closedAt: new Date() } });
      await tx.askMatch.updateMany({
        where: { askId: id, status: 'PENDING' },
        data: { status: 'WITHDRAWN', respondedAt: new Date() },
      });
      await this.events.publish(
        tx,
        'ask.closed',
        { askId: id, askerId, reason: 'CLOSED' },
        { actorUserId: askerId, aggregateType: 'ask', aggregateId: id },
      );
    });
    return this.view(askerId, id);
  }

  /**
   * Public asks that are still open. Guests see what is needed but not who needs it; signed-in
   * members also see the asker.
   */
  async publicSearch(
    viewerId: string | null,
    query: PageQueryDto & {
      q?: string;
      companyId?: string;
      departmentId?: string;
      categoryId?: string;
      cityId?: string;
      groupId?: string;
    },
  ): Promise<Paginated<PublicAskView>> {
    const term = query.q?.trim();
    const companyIds = term
      ? (await this.masterData.searchCompanies(term, 25)).map((company) => company.id)
      : [];
    const askerIds = query.groupId ? await this.masterData.verifiedMembersOf(query.groupId) : null;
    const where = {
      visibility: 'PUBLIC' as const,
      ...(askerIds ? { askerId: { in: askerIds } } : {}),
      status: { in: LIVE_STATUSES },
      expiresAt: { gt: new Date() },
      ...(query.companyId ? { companyId: query.companyId } : {}),
      ...(query.departmentId ? { departmentId: query.departmentId } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.cityId ? { cityId: query.cityId } : {}),
      ...(term
        ? {
            OR: [
              { purpose: { contains: term, mode: 'insensitive' as const } },
              ...(companyIds.length > 0 ? [{ companyId: { in: companyIds } }] : []),
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.db.ask.findMany({
        where,
        orderBy: [{ boostedUntil: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
        ...pageArgs(query),
        select: askSelect,
      }),
      this.db.ask.count({ where }),
    ]);
    const ctx = await this.views.context(
      rows.map((row) => row.companyId),
      viewerId ? rows.map((row) => row.askerId) : [],
    );
    return {
      items: (rows as AskRow[]).map((row) => ({
        id: row.id,
        ...this.targetOf(ctx, row),
        purpose: row.purpose,
        urgency: row.urgency,
        createdAt: row.createdAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
        asker: viewerId ? this.views.person(ctx, row.askerId) : null,
        boosted: Boolean(row.boostedUntil && row.boostedUntil > new Date()),
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async summary(userId: string): Promise<NetworkSummary> {
    const [rule, openAsks, pendingRequests, activeIntroductions, unreadMessages] =
      await Promise.all([
        this.giveToGet(userId),
        this.db.ask.count({ where: { askerId: userId, status: { in: LIVE_STATUSES } } }),
        this.db.askMatch.count({ where: { holderId: userId, status: 'PENDING' } }),
        this.db.introduction.count({
          where: { status: 'ACTIVE', OR: [{ askerId: userId }, { holderId: userId }] },
        }),
        this.introductions.unreadTotal(userId),
      ]);
    return {
      connections: rule.current,
      minConnectionsToAsk: rule.required,
      canAsk: rule.canAsk,
      openAsks,
      pendingRequests,
      activeIntroductions,
      unreadMessages,
    };
  }

  async exportFor(askerId: string) {
    return this.listMine(askerId);
  }

  private async ownRow(askerId: string, id: string): Promise<AskRow> {
    const row = (await this.db.ask.findFirst({
      where: { id, askerId },
      select: askSelect,
    })) as AskRow | null;
    if (!row) throw new ApiError(HttpStatus.NOT_FOUND, 'ASK_NOT_FOUND', 'Ask not found');
    return row;
  }

  private async validTarget(input: AskInput) {
    if (!input.companyId && !input.categoryId) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'TARGET_REQUIRED',
        'Choose a company or a business category',
      );
    }
    const [company, lookups] = await Promise.all([
      input.companyId ? this.masterData.resolveCompany(input.companyId) : null,
      this.masterData.lookups(),
    ]);
    if (input.companyId && !company)
      throw new ApiError(HttpStatus.BAD_REQUEST, 'COMPANY_NOT_FOUND', 'Unknown company');
    if (input.categoryId && !lookups.businessCategories.some((c) => c.id === input.categoryId)) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'CATEGORY_NOT_FOUND', 'Unknown business category');
    }
    if (input.cityId && !lookups.cities.some((c) => c.id === input.cityId)) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'CITY_NOT_FOUND', 'Unknown city');
    }
    if (input.departmentId && !lookups.departments.some((d) => d.id === input.departmentId)) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'DEPARTMENT_NOT_FOUND', 'Unknown department');
    }
    if (
      input.minSeniorityLevelId &&
      !lookups.seniorityLevels.some((l) => l.id === input.minSeniorityLevelId)
    ) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'SENIORITY_NOT_FOUND', 'Unknown seniority level');
    }
    return {
      companyId: company?.id ?? null,
      categoryId: input.categoryId ?? null,
      cityId: input.cityId ?? null,
      departmentId: input.departmentId ?? null,
      minSeniorityLevelId: input.minSeniorityLevelId ?? null,
    };
  }

  private async matchCounts(askIds: string[]): Promise<Map<string, MatchCounts>> {
    const result = new Map<string, MatchCounts>();
    if (askIds.length === 0) return result;
    const groups = await this.db.askMatch.groupBy({
      by: ['askId', 'status'],
      where: { askId: { in: askIds } },
      _count: { _all: true },
    });
    for (const group of groups) {
      const counts = result.get(group.askId) ?? {
        pending: 0,
        accepted: 0,
        declined: 0,
        expired: 0,
        total: 0,
      };
      const n = group._count._all;
      if (group.status === 'PENDING') counts.pending += n;
      if (group.status === 'ACCEPTED') counts.accepted += n;
      if (group.status === 'DECLINED') counts.declined += n;
      if (group.status === 'EXPIRED' || group.status === 'WITHDRAWN') counts.expired += n;
      counts.total += n;
      result.set(group.askId, counts);
    }
    return result;
  }

  private targetOf(ctx: ViewContext, row: AskRow) {
    return this.views.target(ctx, {
      companyId: row.companyId,
      categoryId: row.categoryId,
      cityId: row.cityId,
      departmentId: row.departmentId,
      seniorityLevelId: row.minSeniorityLevelId,
    });
  }

  private toView(ctx: ViewContext, row: AskRow, counts?: MatchCounts): AskView {
    return {
      id: row.id,
      ...this.targetOf(ctx, row),
      purpose: row.purpose,
      urgency: row.urgency,
      visibility: row.visibility,
      status: row.status,
      source: row.source,
      expiresAt: row.expiresAt.toISOString(),
      closedAt: row.closedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      matches: counts ?? { pending: 0, accepted: 0, declined: 0, expired: 0, total: 0 },
      boostedUntil:
        row.boostedUntil && row.boostedUntil > new Date() ? row.boostedUntil.toISOString() : null,
    };
  }
}
