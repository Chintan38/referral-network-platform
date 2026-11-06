import { Inject, Injectable } from '@nestjs/common';
import type { LeaderboardEntry } from '@rnp/shared';
import { MASTER_DATA, type MasterDataReader } from '../../contracts/index.js';
import { PRISMA, UsersService, type Db } from '../../core/index.js';
import { NetworkViews } from './network.views.js';
import { PointsService } from './points.service.js';

const TOP = 10;
/** Members considered before filters (opt-outs, city, group) are applied. */
const CANDIDATE_POOL = 500;

export interface LeaderboardQuery {
  period?: 'all' | 'month';
  cityId?: string;
  groupId?: string;
}

/**
 * Top 10 members by points: referrals made, business closed through them and connections
 * shared. Members who opted out of leaderboards are never listed.
 */
@Injectable()
export class LeaderboardService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(MASTER_DATA) private readonly masterData: MasterDataReader,
    private readonly users: UsersService,
    private readonly points: PointsService,
    private readonly views: NetworkViews,
  ) {}

  async top(query: LeaderboardQuery): Promise<LeaderboardEntry[]> {
    const now = new Date();
    const since =
      query.period === 'month'
        ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
        : null;
    const created = since ? { createdAt: { gte: since } } : {};
    // Everyone with points has made introductions or shared connections.
    const [holders, sharers] = await Promise.all([
      this.db.introduction.groupBy({
        by: ['holderId'],
        where: created,
        _count: { _all: true },
        orderBy: { _count: { holderId: 'desc' } },
        take: CANDIDATE_POOL,
      }),
      this.db.connection.groupBy({
        by: ['ownerId'],
        where: { visibility: 'MATCHING', ...created },
        _count: { _all: true },
        orderBy: { _count: { ownerId: 'desc' } },
        take: CANDIDATE_POOL,
      }),
    ]);
    let candidates = [
      ...new Set([...holders.map((h) => h.holderId), ...sharers.map((s) => s.ownerId)]),
    ];
    if (query.groupId) {
      const members = new Set(await this.masterData.verifiedMembersOf(query.groupId));
      candidates = candidates.filter((id) => members.has(id));
    }
    const profiles = await this.users.profiles(candidates);
    candidates = candidates.filter((id) => {
      const profile = profiles.get(id);
      if (!profile?.active || profile.leaderboardOptOut) return false;
      return !query.cityId || profile.cityId === query.cityId;
    });
    const stats = await this.points.stats(candidates, since);
    const ranked = candidates
      .filter((id) => (stats.get(id)?.points ?? 0) > 0)
      .sort(
        (a, b) =>
          (stats.get(b)?.points ?? 0) - (stats.get(a)?.points ?? 0) ||
          (stats.get(b)?.referralsGiven ?? 0) - (stats.get(a)?.referralsGiven ?? 0) ||
          a.localeCompare(b),
      )
      .slice(0, TOP);
    const ctx = await this.views.context([], ranked);
    return ranked.map((userId, index) => ({
      rank: index + 1,
      person: this.views.person(ctx, userId),
      points: stats.get(userId)?.points ?? 0,
      introductions: stats.get(userId)?.referralsGiven ?? 0,
    }));
  }
}
