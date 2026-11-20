import { Inject, Injectable } from '@nestjs/common';
import type { Outcome } from '@rnp/shared';
import type {
  IntroductionFacts,
  ListedContact,
  NetworkPlatformStats,
  NetworkRelations,
  ReferralStats,
} from '../../contracts/index.js';
import { PRISMA, type Db } from '../../core/index.js';
import { BrowseService } from './browse.service.js';
import { IntroductionsService } from './introductions.service.js';

const factsSelect = {
  id: true,
  askId: true,
  askerId: true,
  holderId: true,
  askerOutcome: true,
  holderOutcome: true,
  askerDealValue: true,
  holderDealValue: true,
  createdAt: true,
} as const;

type FactsRow = {
  id: string;
  askId: string;
  askerId: string;
  holderId: string;
  askerOutcome: Outcome | null;
  holderOutcome: Outcome | null;
  askerDealValue: number | null;
  holderDealValue: number | null;
  createdAt: Date;
};

function toFacts(row: FactsRow): IntroductionFacts {
  return {
    id: row.id,
    askId: row.askId,
    askerId: row.askerId,
    holderId: row.holderId,
    askerOutcome: row.askerOutcome,
    holderOutcome: row.holderOutcome,
    // The asker received the business, so the asker's value wins.
    dealValue: row.askerDealValue ?? row.holderDealValue,
    createdAt: row.createdAt,
  };
}

/**
 * Implements the NETWORK_RELATIONS contract: relationships, referral totals and introduction
 * facts for the profiles, points and testimonials modules.
 */
@Injectable()
export class NetworkRelationsService implements NetworkRelations {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly introductions: IntroductionsService,
    private readonly browse: BrowseService,
  ) {}

  listedContacts(query: {
    text?: string;
    companyIds: string[];
    categoryId?: string;
    limit: number;
  }): Promise<ListedContact[]> {
    return this.browse.search(query);
  }

  areConnected(userA: string, userB: string): Promise<boolean> {
    return this.introductions.areConnected(userA, userB);
  }

  /** Business counts only introductions where either side recorded business closed. */
  async memberStats(userIds: string[]): Promise<Map<string, ReferralStats>> {
    const ids = [...new Set(userIds)];
    const result = new Map<string, ReferralStats>();
    if (ids.length === 0) return result;
    const [given, received, closed] = await Promise.all([
      this.db.introduction.groupBy({
        by: ['holderId'],
        where: { holderId: { in: ids } },
        _count: { _all: true },
      }),
      this.db.introduction.groupBy({
        by: ['askerId'],
        where: { askerId: { in: ids } },
        _count: { _all: true },
      }),
      this.db.introduction.findMany({
        where: {
          AND: [
            { OR: [{ holderId: { in: ids } }, { askerId: { in: ids } }] },
            { OR: [{ askerOutcome: 'BUSINESS_CLOSED' }, { holderOutcome: 'BUSINESS_CLOSED' }] },
          ],
        },
        select: factsSelect,
      }),
    ]);
    for (const id of ids) {
      result.set(id, {
        referralsGiven: 0,
        referralsReceived: 0,
        businessGiven: 0,
        businessGivenCount: 0,
        businessReceived: 0,
        businessReceivedCount: 0,
      });
    }
    for (const row of given) result.get(row.holderId)!.referralsGiven = row._count._all;
    for (const row of received) result.get(row.askerId)!.referralsReceived = row._count._all;
    for (const row of closed as FactsRow[]) {
      const value = toFacts(row).dealValue ?? 0;
      const holder = result.get(row.holderId);
      if (holder) {
        holder.businessGiven += value;
        holder.businessGivenCount += 1;
      }
      const asker = result.get(row.askerId);
      if (asker) {
        asker.businessReceived += value;
        asker.businessReceivedCount += 1;
      }
    }
    return result;
  }

  async platformStats(): Promise<NetworkPlatformStats> {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const [asks, openAsks, asksLast30Days, matched, introductions, judged, positive] =
      await Promise.all([
        this.db.ask.count(),
        this.db.ask.count({ where: { status: { in: ['OPEN', 'MATCHED'] } } }),
        this.db.ask.count({ where: { createdAt: { gte: since } } }),
        this.db.ask.count({ where: { matches: { some: {} } } }),
        this.db.introduction.count(),
        this.db.introduction.count({ where: { askerOutcome: { not: null } } }),
        this.db.introduction.count({
          where: { askerOutcome: { in: ['INTRO_DONE', 'BUSINESS_CLOSED'] } },
        }),
      ]);
    const share = (part: number, whole: number) =>
      whole === 0 ? null : Math.round((part / whole) * 1000) / 1000;
    return {
      asks,
      openAsks,
      asksLast30Days,
      matchRate: share(matched, asks),
      introductions,
      successRate: share(positive, judged),
    };
  }

  async holdersInCategory(categoryId: string): Promise<number> {
    const holders = await this.db.connection.groupBy({
      by: ['ownerId'],
      where: { categoryId, visibility: 'MATCHING' },
    });
    return holders.length;
  }

  async introduction(introductionId: string): Promise<IntroductionFacts | null> {
    const row = await this.db.introduction.findUnique({
      where: { id: introductionId },
      select: factsSelect,
    });
    return row ? toFacts(row as FactsRow) : null;
  }

  async introductionsAfter(afterId: string | null, limit: number): Promise<IntroductionFacts[]> {
    const rows = await this.db.introduction.findMany({
      where: afterId ? { id: { gt: afterId } } : {},
      orderBy: { id: 'asc' },
      take: limit,
      select: factsSelect,
    });
    return (rows as FactsRow[]).map(toFacts);
  }
}
