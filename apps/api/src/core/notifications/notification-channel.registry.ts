import { Injectable } from '@nestjs/common';
import type { MessageChannel, NotificationChannel } from '@rnp/plugin-sdk';

/** Delivery channels by key: IN_APP and EMAIL are built in; SMS and WhatsApp come as plugins. */
@Injectable()
export class NotificationChannelRegistry {
  private readonly channels = new Map<MessageChannel, NotificationChannel>();

  register(channel: NotificationChannel): void {
    if (this.channels.has(channel.key)) {
      throw new Error(`Notification channel "${channel.key}" is already registered`);
    }
    this.channels.set(channel.key, channel);
  }

  get(key: MessageChannel): NotificationChannel | undefined {
    return this.channels.get(key);
  }

  async list(): Promise<Array<{ key: MessageChannel; label: string; configured: boolean }>> {
    const result = [];
    for (const channel of this.channels.values()) {
      result.push({
        key: channel.key,
        label: channel.label,
        configured: await channel.isConfigured(),
      });
    }
    return result;
  }
}
