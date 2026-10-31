/**
 * Notification channels.
 *
 * The core keeps a registry of channels. Built-in channels are IN_APP and EMAIL.
 * SMS and WhatsApp channels are added later as plugins implementing this interface.
 */

import type { MessageChannel } from './manifest.js';

export interface NotificationRecipient {
  userId?: string;
  email?: string;
  phone?: string;
  name?: string;
}

export interface RenderedNotification {
  /** Notification type, for example `auth.otp` or `core.welcome`. Usually the template key. */
  type: string;
  recipient: NotificationRecipient;
  subject: string | null;
  text: string;
  html: string | null;
  /** Structured data for in-app rendering and deep links. */
  data: Record<string, unknown>;
}

export interface NotificationSendResult {
  providerMessageId: string | null;
}

export interface NotificationChannel {
  readonly key: MessageChannel;
  readonly label: string;
  /** True when the channel has the configuration it needs to deliver messages. */
  isConfigured(): Promise<boolean>;
  send(message: RenderedNotification): Promise<NotificationSendResult>;
}
