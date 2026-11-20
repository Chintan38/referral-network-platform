import { Inject, Injectable } from '@nestjs/common';
import { MASTER_DATA, type MasterDataReader } from '../../contracts/index.js';
import { ModerationRegistry, PRISMA, type Db } from '../../core/index.js';
import { NETWORK_MODULE_KEY } from './network.manifest.js';
import { describeTarget, NetworkViews } from './network.views.js';

export const REMOVED_MESSAGE = 'Removed by a moderator.';
const LIVE: Array<'OPEN' | 'MATCHED'> = ['OPEN', 'MATCHED'];

/**
 * Registers network content with the moderation tools: asks, chat messages and Browse
 * listings. Connections themselves are never shown to moderators; a Browse listing shows only
 * what is already public (name, company, category).
 */
@Injectable()
export class NetworkModeration {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(MASTER_DATA) private readonly masterData: MasterDataReader,
    private readonly views: NetworkViews,
    registry: ModerationRegistry,
  ) {
    registry.register({
      type: 'ASK',
      moduleKey: NETWORK_MODULE_KEY,
      label: 'Ask',
      describe: (id) => this.describeAsk(id),
      takeDown: (id) => this.closeAsk(id),
      recent: async (limit) =>
        (
          await this.db.ask.findMany({
            where: { visibility: 'PUBLIC', status: { in: LIVE } },
            orderBy: { createdAt: 'desc' },
            take: limit,
            select: { id: true },
          })
        ).map((row) => row.id),
    });
    registry.register({
      type: 'MESSAGE',
      moduleKey: NETWORK_MODULE_KEY,
      label: 'Chat message',
      describe: async (id) => {
        const row = await this.db.message.findUnique({
          where: { id },
          select: { senderId: true, body: true },
        });
        return row
          ? {
              ownerId: row.senderId,
              title: 'Chat message',
              text: row.body,
              href: null,
              visible: row.body !== REMOVED_MESSAGE,
            }
          : null;
      },
      takeDown: async (id) => {
        await this.db.message.updateMany({ where: { id }, data: { body: REMOVED_MESSAGE } });
      },
    });
    registry.register({
      type: 'BROWSE_LISTING',
      moduleKey: NETWORK_MODULE_KEY,
      label: 'Browse listing',
      describe: (id) => this.describeListing(id),
      takeDown: async (id) => {
        await this.db.connection.updateMany({
          where: { id },
          data: { listedAt: null, publicName: null },
        });
      },
      recent: async (limit) =>
        (
          await this.db.connection.findMany({
            where: { listedAt: { not: null } },
            orderBy: { listedAt: 'desc' },
            take: limit,
            select: { id: true },
          })
        ).map((row) => row.id),
    });
  }

  private async describeAsk(id: string) {
    const ask = await this.db.ask.findUnique({
      where: { id },
      select: {
        askerId: true,
        companyId: true,
        categoryId: true,
        cityId: true,
        departmentId: true,
        minSeniorityLevelId: true,
        purpose: true,
        status: true,
        visibility: true,
      },
    });
    if (!ask) return null;
    const ctx = await this.views.context([ask.companyId]);
    return {
      ownerId: ask.askerId,
      title: describeTarget(
        this.views.target(ctx, {
          companyId: ask.companyId,
          categoryId: ask.categoryId,
          cityId: ask.cityId,
          departmentId: ask.departmentId,
          seniorityLevelId: ask.minSeniorityLevelId,
        }),
      ),
      text: ask.purpose,
      href: ask.visibility === 'PUBLIC' ? '/asks' : null,
      visible: LIVE.includes(ask.status as 'OPEN' | 'MATCHED'),
    };
  }

  /** Closes the ask, removes it from the public search and withdraws pending requests. */
  private async closeAsk(id: string): Promise<void> {
    const now = new Date();
    await this.db.$transaction([
      this.db.ask.updateMany({
        where: { id, status: { in: LIVE } },
        data: { status: 'CLOSED', closedAt: now },
      }),
      this.db.ask.updateMany({ where: { id }, data: { visibility: 'NETWORK' } }),
      this.db.askMatch.updateMany({
        where: { askId: id, status: 'PENDING' },
        data: { status: 'WITHDRAWN', respondedAt: now },
      }),
    ]);
  }

  private async describeListing(id: string) {
    const row = await this.db.connection.findUnique({
      where: { id },
      select: {
        ownerId: true,
        companyId: true,
        categoryId: true,
        publicName: true,
        listedAt: true,
      },
    });
    if (!row) return null;
    const [companies, lookups] = await Promise.all([
      this.masterData.companies([row.companyId]),
      this.masterData.lookups(),
    ]);
    const category = lookups.businessCategories.find((c) => c.id === row.categoryId)?.name;
    return {
      ownerId: row.ownerId,
      // Only what Browse shows publicly; never the encrypted contact details.
      title: row.publicName ?? 'No longer listed',
      text: [companies.get(row.companyId)?.name, category].filter(Boolean).join(' · '),
      href: row.listedAt ? '/browse' : null,
      visible: row.listedAt !== null,
    };
  }
}
