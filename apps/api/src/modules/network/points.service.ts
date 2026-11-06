import { Inject, Injectable } from '@nestjs/common';
import { EMPTY_MEMBER_STATS, type MemberStats } from '@rnp/shared';
import { PRISMA, SettingsService, type Db } from '../../core/index.js';
import { networkSettings } from './network.manifest.js';

export interface PointRules {
  perReferral: number;
  perBusinessClosed: number;
  perConnection: number;
}

/**
 * Points and referral totals, computed from introductions and connections. The platform is
 * free; members earn points for sharing referrals:
 * - each introduction they made (a request they accepted),
 * - each of those that closed business,
 * - each connection they share for matching.
 * Business values come from the outcomes both sides record; the asker's value wins because
 * the asker is the one who received the business.
 */
@Injectable()
export class PointsService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly settings: SettingsService,
  ) {}

  async rules(): Promise<PointRules> {
    const [perReferral, perBusinessClosed, perConnection] = await Promise.all([
      this.settings.getNumber(networkSettings.pointsPerReferral),
      this.settings.getNumber(networkSettings.pointsPerBusinessClosed),
      this.settings.getNumber(networkSettings.pointsPerConnection),
    ]);
    return { perReferral, perBusinessClosed, perConnection };
  }

  /** Totals for each user; with `since`, only activity from that time on. */
  async stats(userIds: string[], since: Date | null = null): Promise<Map<string, MemberStats>> {
    const ids = [...new Set(userIds)];
    const result = new Map<string, MemberStats>();
    if (ids.length === 0) return result;
    const created = since ? { createdAt: { gte: since } } : {};
    const [rules, given, received, closed, connections] = await Promise.all([
      this.rules(),
      this.db.introduction.groupBy({
        by: ['holderId'],
        where: { holderId: { in: ids }, ...created },
        _count: { _all: true },
      }),
      this.db.introduction.groupBy({
        by: ['askerId'],
        where: { askerId: { in: ids }, ...created },
        _count: { _all: true },
      }),
      this.db.introduction.findMany({
        where: {
          ...created,
          AND: [
            { OR: [{ holderId: { in: ids } }, { askerId: { in: ids } }] },
            { OR: [{ askerOutcome: 'BUSINESS_CLOSED' }, { holderOutcome: 'BUSINESS_CLOSED' }] },
          ],
        },
        select: { askerId: true, holderId: true, askerDealValue: true, holderDealValue: true },
      }),
      this.db.connection.groupBy({
        by: ['ownerId'],
        where: { ownerId: { in: ids }, visibility: 'MATCHING', ...created },
        _count: { _all: true },
      }),
    ]);
    const get = (userId: string) => {
      let entry = result.get(userId);
      if (!entry) {
        entry = { ...EMPTY_MEMBER_STATS };
        result.set(userId, entry);
      }
      return entry;
    };
    for (const id of ids) get(id);
    for (const row of given) get(row.holderId).referralsGiven = row._count._all;
    for (const row of received) get(row.askerId).referralsReceived = row._count._all;
    for (const row of closed) {
      const value = row.askerDealValue ?? row.holderDealValue ?? 0;
      if (result.has(row.holderId)) {
        const holder = get(row.holderId);
        holder.businessGiven += value;
        holder.businessGivenCount += 1;
      }
      if (result.has(row.askerId)) {
        const asker = get(row.askerId);
        asker.businessReceived += value;
        asker.businessReceivedCount += 1;
      }
    }
    const shared = new Map(connections.map((row) => [row.ownerId, row._count._all]));
    for (const [userId, entry] of result) {
      entry.points =
        entry.referralsGiven * rules.perReferral +
        entry.businessGivenCount * rules.perBusinessClosed +
        (shared.get(userId) ?? 0) * rules.perConnection;
    }
    return result;
  }
}
