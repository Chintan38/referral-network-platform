import { Inject, Injectable } from '@nestjs/common';
import type { MessageChannel } from '@rnp/plugin-sdk';
import { ENV, NotificationsService, UsersService, type Env } from '../../core/index.js';

export interface NetworkNotification {
  userId: string;
  templateKey: string;
  channels: MessageChannel[];
  variables: Record<string, string | number>;
  /** Path inside the web app, for example /chats/<id>. */
  path: string;
  /** Repeated calls with the same key deliver once (keeps retried jobs idempotent). */
  dedupeKey?: string;
}

/**
 * Sends network notifications. Email goes only to members who keep email notifications on;
 * in-app notifications are always created.
 */
@Injectable()
export class NetworkNotifier {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly users: UsersService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  link(path: string): string {
    return `${this.env.PUBLIC_BASE_URL.replace(/\/$/, '')}${path}`;
  }

  async notify(input: NetworkNotification): Promise<void> {
    const profile = (await this.users.profiles([input.userId])).get(input.userId);
    if (!profile) return;
    const variables = { ...input.variables, link: this.link(input.path) };
    for (const channel of input.channels) {
      if (channel === 'EMAIL' && !profile.emailNotifications) continue;
      const email = channel === 'EMAIL' ? await this.users.emailOf(input.userId) : null;
      if (channel === 'EMAIL' && !email) continue;
      await this.notifications.send(
        {
          channel,
          templateKey: input.templateKey,
          recipient: {
            userId: input.userId,
            ...(email ? { email } : {}),
            ...(profile.fullName ? { name: profile.fullName } : {}),
          },
          variables,
          // The web app links in-app notifications through data.href.
          data: { href: input.path },
        },
        input.dedupeKey ? { dedupeKey: `${input.dedupeKey}-${channel.toLowerCase()}` } : {},
      );
    }
  }
}
