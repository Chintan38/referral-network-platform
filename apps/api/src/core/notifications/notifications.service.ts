import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { MessageChannel, NotificationRecipient } from '@rnp/plugin-sdk';
import type { Job } from 'bullmq';
import type { Db } from '../database/prisma.js';
import { ApiError } from '../http/api-error.js';
import { pageArgs, type Paginated, type PageQueryDto } from '../http/pagination.js';
import { QUEUES, QueueService } from '../queue/queue.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { PRISMA } from '../tokens.js';
import { EmailChannel, InAppChannel } from './channels.js';
import { MessageTemplatesService } from './message-templates.service.js';
import { NotificationChannelRegistry } from './notification-channel.registry.js';
import { renderTemplate, type TemplateVariables } from './template-renderer.js';

export interface SendNotificationInput {
  channel: MessageChannel;
  templateKey: string;
  recipient: NotificationRecipient;
  variables?: TemplateVariables;
  locale?: string;
  data?: Record<string, unknown>;
}

const DELIVER_JOB = 'deliver';

/**
 * Renders message templates and delivers them through registered channels.
 * send() queues the delivery (retried with backoff); deliver() sends immediately and is used by
 * the queue worker and by event handlers that already run in the background.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly queues: QueueService,
    private readonly channels: NotificationChannelRegistry,
    private readonly templates: MessageTemplatesService,
    private readonly settings: SettingsService,
    inApp: InAppChannel,
    email: EmailChannel,
  ) {
    this.channels.register(inApp);
    this.channels.register(email);
    this.queues.registerProcessor<SendNotificationInput>(
      QUEUES.notifications,
      DELIVER_JOB,
      async (job: Job<SendNotificationInput>) => {
        await this.deliver(job.data);
      },
    );
  }

  /**
   * Queues a delivery. `dedupeKey` (letters, digits, dashes) makes repeated calls with the same
   * key deliver once, which keeps retried event handlers idempotent.
   */
  async send(input: SendNotificationInput, options: { dedupeKey?: string } = {}): Promise<void> {
    await this.queues.add(QUEUES.notifications, DELIVER_JOB, input, {
      attempts: 5,
      backoff: { type: 'exponential', delay: 2_000 },
      ...(options.dedupeKey ? { jobId: `notify-${options.dedupeKey}` } : {}),
    });
  }

  async deliver(input: SendNotificationInput): Promise<void> {
    const channel = this.channels.get(input.channel);
    if (!channel) throw new Error(`Notification channel ${input.channel} is not registered`);
    const locale = input.locale ?? (await this.settings.getString('platform.default_locale'));
    const template = await this.templates.resolve(input.templateKey, input.channel, locale);
    const variables: TemplateVariables = {
      platformName: await this.settings.getString('platform.name'),
      ...(input.variables ?? {}),
    };
    await channel.send({
      type: input.templateKey,
      recipient: input.recipient,
      subject: template.subject ? renderTemplate(template.subject, variables, 'text') : null,
      text: renderTemplate(template.bodyText, variables, 'text'),
      html: template.bodyHtml ? renderTemplate(template.bodyHtml, variables, 'html') : null,
      data: input.data ?? {},
    });
    this.logger.debug(`Delivered ${input.templateKey} via ${input.channel}`);
  }

  async listForUser(userId: string, query: PageQueryDto & { unreadOnly?: boolean }) {
    const where = { userId, ...(query.unreadOnly ? { readAt: null } : {}) };
    const [items, total] = await Promise.all([
      this.db.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...pageArgs(query),
        select: {
          id: true,
          type: true,
          title: true,
          body: true,
          data: true,
          readAt: true,
          createdAt: true,
        },
      }),
      this.db.notification.count({ where }),
    ]);
    const result: Paginated<(typeof items)[number]> = {
      items,
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
    return result;
  }

  async unreadCount(userId: string): Promise<number> {
    return this.db.notification.count({ where: { userId, readAt: null } });
  }

  async markRead(userId: string, id: string): Promise<void> {
    const result = await this.db.notification.updateMany({
      where: { id, userId, deletedAt: null },
      data: { readAt: new Date() },
    });
    if (result.count === 0) {
      throw new ApiError(HttpStatus.NOT_FOUND, 'NOTIFICATION_NOT_FOUND', 'Notification not found');
    }
  }

  async markAllRead(userId: string): Promise<number> {
    const result = await this.db.notification.updateMany({
      where: { userId, readAt: null, deletedAt: null },
      data: { readAt: new Date() },
    });
    return result.count;
  }
}
