import { Injectable } from '@nestjs/common';
import { normalizeEmail, NotificationsService } from '../../../core/index.js';
import type { IdentityChannel } from './identity-channel.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

@Injectable()
export class EmailIdentityChannel implements IdentityChannel {
  readonly key = 'EMAIL' as const;

  constructor(private readonly notifications: NotificationsService) {}

  normalize(identifier: string): string {
    return normalizeEmail(identifier);
  }

  isValid(identifier: string): boolean {
    return identifier.length <= 254 && EMAIL_PATTERN.test(identifier);
  }

  async deliverCode(
    identifier: string,
    code: string,
    ttlMinutes: number,
    locale?: string,
  ): Promise<void> {
    await this.notifications.send({
      channel: 'EMAIL',
      templateKey: 'auth.otp',
      recipient: { email: identifier },
      variables: { code, ttlMinutes },
      ...(locale ? { locale } : {}),
    });
  }
}
