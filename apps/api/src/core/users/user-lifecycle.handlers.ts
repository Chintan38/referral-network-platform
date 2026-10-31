import { Inject, Injectable } from '@nestjs/common';
import type { DomainEvent } from '@rnp/plugin-sdk';
import type { Env } from '../../config/env.js';
import { HandlesEvent } from '../events/handles-event.decorator.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { ENV } from '../tokens.js';
import { UsersService } from './users.service.js';

/**
 * Core reactions to user lifecycle events. Deliveries use the event id as dedupe key so a
 * retried handler never notifies twice.
 */
@Injectable()
export class UserLifecycleHandlers {
  constructor(
    private readonly users: UsersService,
    private readonly notifications: NotificationsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @HandlesEvent('user.registered', 'core.welcome-notification')
  async onRegistered(event: DomainEvent<'user.registered'>): Promise<void> {
    const user = await this.users.findById(event.payload.userId);
    if (!user) return;
    const pending = user.status === 'PENDING_APPROVAL';
    await this.notifications.send(
      {
        channel: 'IN_APP',
        templateKey: pending ? 'core.pending_approval' : 'core.welcome',
        recipient: { userId: user.id },
        locale: user.profile?.locale,
        data: { href: pending ? '/dashboard' : '/settings/profile' },
      },
      { dedupeKey: `${event.id}-in-app` },
    );
  }

  @HandlesEvent('user.status_changed', 'core.approval-notification')
  async onStatusChanged(event: DomainEvent<'user.status_changed'>): Promise<void> {
    const { userId, from, to } = event.payload;
    if (from !== 'PENDING_APPROVAL' || to !== 'ACTIVE') return;
    const user = await this.users.findById(userId);
    if (!user) return;
    await this.notifications.send(
      {
        channel: 'IN_APP',
        templateKey: 'core.account_approved',
        recipient: { userId },
        locale: user.profile?.locale,
        data: { href: '/dashboard' },
      },
      { dedupeKey: `${event.id}-in-app` },
    );
    await this.notifications.send(
      {
        channel: 'EMAIL',
        templateKey: 'core.account_approved',
        recipient: { userId, email: user.email },
        locale: user.profile?.locale,
        variables: {
          name: user.profile?.fullName ?? user.email,
          loginUrl: `${this.env.PUBLIC_BASE_URL}/login`,
        },
      },
      { dedupeKey: `${event.id}-email` },
    );
  }
}
