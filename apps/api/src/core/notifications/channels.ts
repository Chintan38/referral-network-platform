import { Inject, Injectable } from '@nestjs/common';
import type {
  NotificationChannel,
  NotificationSendResult,
  RenderedNotification,
} from '@rnp/plugin-sdk';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Db } from '../database/prisma.js';
import { SettingsService } from '../settings/settings.service.js';
import { PRISMA } from '../tokens.js';
import { EmailTransportFactory } from './email/email-transport.factory.js';
import { toHeaderSafe } from './template-renderer.js';

/** Stores the notification in the `notifications` table for the web app. */
@Injectable()
export class InAppChannel implements NotificationChannel {
  readonly key = 'IN_APP' as const;
  readonly label = 'In-app';

  constructor(@Inject(PRISMA) private readonly db: Db) {}

  async isConfigured(): Promise<boolean> {
    return true;
  }

  async send(message: RenderedNotification): Promise<NotificationSendResult> {
    if (!message.recipient.userId) throw new Error('In-app notifications need a userId');
    const row = await this.db.notification.create({
      data: {
        userId: message.recipient.userId,
        type: message.type,
        title: message.subject ?? message.type,
        body: message.text,
        data: message.data as Prisma.InputJsonValue,
      },
      select: { id: true },
    });
    return { providerMessageId: row.id };
  }
}

/** Sends email through the provider selected in settings (SMTP, Resend, SES or log). */
@Injectable()
export class EmailChannel implements NotificationChannel {
  readonly key = 'EMAIL' as const;
  readonly label = 'Email';

  constructor(
    private readonly transports: EmailTransportFactory,
    private readonly settings: SettingsService,
  ) {}

  async isConfigured(): Promise<boolean> {
    return (await this.transports.create()) !== null;
  }

  async send(message: RenderedNotification): Promise<NotificationSendResult> {
    if (!message.recipient.email) throw new Error('Email notifications need an email address');
    const transport = await this.transports.create();
    if (!transport) throw new Error('Email provider is not configured');
    const fromAddress = await this.settings.getString('email.from_address');
    const fromName = toHeaderSafe(await this.settings.getString('email.from_name'));
    const replyTo = await this.settings.getString('email.reply_to');
    const result = await transport.send({
      from: fromName ? `"${fromName.replace(/"/g, '')}" <${fromAddress}>` : fromAddress,
      to: message.recipient.email,
      replyTo: replyTo || null,
      subject: toHeaderSafe(message.subject ?? ''),
      text: message.text,
      html: message.html,
    });
    return { providerMessageId: result.messageId };
  }
}
