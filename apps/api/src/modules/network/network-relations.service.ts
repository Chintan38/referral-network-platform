import { Inject, Injectable } from '@nestjs/common';
import type { MemberStats } from '@rnp/shared';
import type { NetworkRelations } from '../../contracts/index.js';
import { PRISMA, type Db } from '../../core/index.js';
import { IntroductionsService } from './introductions.service.js';
import { PointsService } from './points.service.js';

/** Implements the NETWORK_RELATIONS contract for the profiles module. */
@Injectable()
export class NetworkRelationsService implements NetworkRelations {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly introductions: IntroductionsService,
    private readonly points: PointsService,
  ) {}

  areConnected(userA: string, userB: string): Promise<boolean> {
    return this.introductions.areConnected(userA, userB);
  }

  memberStats(userIds: string[]): Promise<Map<string, MemberStats>> {
    return this.points.stats(userIds);
  }

  async holdersInCategory(categoryId: string): Promise<number> {
    const holders = await this.db.connection.groupBy({
      by: ['ownerId'],
      where: { categoryId, visibility: 'MATCHING' },
    });
    return holders.length;
  }
}
