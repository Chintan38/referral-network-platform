import { Inject, Injectable, Logger } from '@nestjs/common';
import type { DomainEvent } from '@rnp/plugin-sdk';
import {
  EventBus,
  HandlesEvent,
  PersonalDataRegistry,
  PRISMA,
  QUEUES,
  QueueService,
  SettingsService,
  type Db,
} from '../../core/index.js';
import { AsksService } from './asks.service.js';
import { ConnectionsService } from './connections.service.js';
import { IntroductionsService } from './introductions.service.js';
import { MagicAskService } from './magic-ask.service.js';
import { NETWORK_MODULE_KEY, networkSettings } from './network.manifest.js';
import { NetworkNotifier } from './network.notifier.js';
import { describeTarget, NetworkViews } from './network.views.js';

const EXPIRY_JOB = 'network.expire';
const EXPIRY_EVERY_MS = 15 * 60_000;
/** Asks expired per run; the next run continues. */
const EXPIRY_BATCH = 500;
/** Expired Magic Ask searches are deleted after this many days. */
const GUEST_QUERY_RETENTION_DAYS = 30;
export const ERASED_PURPOSE = 'Removed at the request of the member.';
export const ERASED_MESSAGE = 'Message deleted at the request of the member.';

/** Background work of the network module: expiry, Magic Ask hand-off and DPDP data rights. */
@Injectable()
export class NetworkHandlers {
  private readonly logger = new Logger(NetworkHandlers.name);

  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly settings: SettingsService,
    private readonly events: EventBus,
    private readonly notifier: NetworkNotifier,
    private readonly views: NetworkViews,
    private readonly magicAsk: MagicAskService,
    private readonly connections: ConnectionsService,
    private readonly asks: AsksService,
    private readonly introductions: IntroductionsService,
    queues: QueueService,
    personalData: PersonalDataRegistry,
  ) {
    queues.registerProcessor(QUEUES.maintenance, EXPIRY_JOB, () => this.expire());
    queues.registerScheduler(QUEUES.maintenance, 'network-expiry', EXPIRY_EVERY_MS, EXPIRY_JOB);
    personalData.register({
      moduleKey: NETWORK_MODULE_KEY,
      export: (userId) => this.exportFor(userId),
      erase: (userId) => this.eraseFor(userId),
    });
  }

  /** A member who searched before signing in gets the ask once they meet give-to-get. */
  @HandlesEvent('connection.created', 'network.convert-magic-asks')
  async onConnectionCreated(event: DomainEvent<'connection.created'>): Promise<void> {
    await this.magicAsk.convertPendingClaims(event.payload.ownerId);
  }

  /** Expires asks past their date and requests nobody answered in time. */
  async expire(): Promise<{ asks: number; matches: number; guestQueries: number }> {
    const now = new Date();
    const due = await this.db.ask.findMany({
      where: { status: { in: ['OPEN', 'MATCHED'] }, expiresAt: { lte: now } },
      take: EXPIRY_BATCH,
      select: {
        id: true,
        askerId: true,
        companyId: true,
        categoryId: true,
        cityId: true,
        departmentId: true,
        minSeniorityLevelId: true,
      },
    });
    let asks = 0;
    for (const ask of due) {
      const changed = await this.db.$transaction(async (tx) => {
        const updated = await tx.ask.updateMany({
          where: { id: ask.id, status: { in: ['OPEN', 'MATCHED'] } },
          data: { status: 'EXPIRED', closedAt: now },
        });
        if (updated.count === 0) return false;
        await tx.askMatch.updateMany({
          where: { askId: ask.id, status: 'PENDING' },
          data: { status: 'EXPIRED', respondedAt: now },
        });
        await this.events.publish(
          tx,
          'ask.closed',
          { askId: ask.id, askerId: ask.askerId, reason: 'EXPIRED' },
          { aggregateType: 'ask', aggregateId: ask.id },
        );
        return true;
      });
      if (!changed) continue;
      asks += 1;
      const ctx = await this.views.context([ask.companyId]);
      await this.notifier.notify({
        userId: ask.askerId,
        templateKey: 'network.ask_expired',
        channels: ['IN_APP'],
        variables: {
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
        path: `/my-asks/${ask.id}`,
        dedupeKey: `ask-expired-${ask.id}`,
      });
    }

    const responseDays = await this.settings.getNumber(networkSettings.matchResponseDays);
    const matches = await this.db.askMatch.updateMany({
      where: {
        status: 'PENDING',
        createdAt: { lt: new Date(now.getTime() - responseDays * 86_400_000) },
      },
      data: { status: 'EXPIRED', respondedAt: now },
    });
    await this.db.ask.updateMany({
      where: { boostedUntil: { lte: now } },
      data: { boostedUntil: null },
    });
    const guestQueries = await this.db.guestQuery.deleteMany({
      where: {
        expiresAt: { lt: new Date(now.getTime() - GUEST_QUERY_RETENTION_DAYS * 86_400_000) },
      },
    });
    if (asks || matches.count || guestQueries.count) {
      this.logger.log(
        `Expired ${asks} asks and ${matches.count} requests; deleted ${guestQueries.count} old searches`,
      );
    }
    return { asks, matches: matches.count, guestQueries: guestQueries.count };
  }

  /** DPDP export. Includes the contact names the member stored; phones are never decrypted. */
  async exportFor(userId: string) {
    const [connections, asks, requests, introductions, messages] = await Promise.all([
      this.connections.exportFor(userId),
      this.asks.exportFor(userId),
      this.introductions.incoming(userId),
      this.introductions.list(userId),
      this.db.message.findMany({
        where: { senderId: userId },
        orderBy: { createdAt: 'asc' },
        select: { introductionId: true, body: true, createdAt: true },
      }),
    ]);
    return {
      connections,
      asks,
      requestsReceived: requests,
      introductions,
      messagesSent: messages,
    };
  }

  /**
   * DPDP erasure. Connections are deleted with their encrypted contact details; asks and the
   * member's chat messages are emptied; open requests are withdrawn and chats are closed so the
   * other side keeps a readable (but anonymised) history.
   */
  async eraseFor(userId: string): Promise<void> {
    const now = new Date();
    const live = { in: ['OPEN', 'MATCHED'] as Array<'OPEN' | 'MATCHED'> };
    await this.db.$transaction([
      this.db.connection.updateMany({
        where: { ownerId: userId },
        data: {
          deletedAt: now,
          contactNameEnc: null,
          contactPhoneEnc: null,
          notes: null,
          designation: null,
          address: null,
          branch: null,
          listedAt: null,
          publicName: null,
        },
      }),
      this.db.askMatch.updateMany({
        where: { status: 'PENDING', OR: [{ holderId: userId }, { ask: { askerId: userId } }] },
        data: { status: 'WITHDRAWN', respondedAt: now },
      }),
      this.db.askMatch.updateMany({
        where: { holderId: userId, declineReason: { not: null } },
        data: { declineReason: null },
      }),
      this.db.ask.updateMany({
        where: { askerId: userId, status: live },
        data: { status: 'CLOSED', closedAt: now },
      }),
      this.db.ask.updateMany({
        where: { askerId: userId },
        data: { purpose: ERASED_PURPOSE, deletedAt: now },
      }),
      this.db.introduction.updateMany({
        where: { status: 'ACTIVE', OR: [{ askerId: userId }, { holderId: userId }] },
        data: { status: 'CLOSED', closedAt: now },
      }),
      this.db.introduction.updateMany({
        where: { askerId: userId },
        data: { askerFeedback: null },
      }),
      this.db.introduction.updateMany({
        where: { holderId: userId },
        data: { holderFeedback: null },
      }),
      this.db.message.updateMany({ where: { senderId: userId }, data: { body: ERASED_MESSAGE } }),
      this.db.guestQuery.deleteMany({ where: { claimedById: userId } }),
    ]);
  }
}
