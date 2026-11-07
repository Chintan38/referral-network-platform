/**
 * Domain events.
 *
 * Modules never call each other's internals. They publish events through the core event bus
 * (stored in the `event_outbox` table inside the same database transaction as the change)
 * and other modules consume them asynchronously with retries.
 *
 * Modules and plugins add their own events with TypeScript declaration merging:
 *
 *   declare module '@rnp/plugin-sdk' {
 *     interface EventMap {
 *       'ask.matched': { askId: string; matchCount: number };
 *     }
 *   }
 */

export type UserStatusValue = 'ACTIVE' | 'PENDING_APPROVAL' | 'BLOCKED';

export interface EventMap {
  'user.registered': { userId: string; email: string; method: 'email_otp' | 'admin' | 'seed' };
  'user.status_changed': {
    userId: string;
    from: UserStatusValue;
    to: UserStatusValue;
    reason: string | null;
  };
  'user.role_granted': { userId: string; roleKey: string; scopeType: string; scopeId: string };
  'user.role_revoked': { userId: string; roleKey: string; scopeType: string; scopeId: string };
  'user.logged_in': { userId: string; sessionId: string; method: 'email_otp' };
  'module.toggled': { moduleKey: string; enabled: boolean };
  'settings.changed': { keys: string[] };
  /** Personal data of the user was erased on request (DPDP). Modules erase their own data. */
  'user.erased': { userId: string };
  /** Profile details or the profile photo changed. */
  'user.profile_updated': { userId: string };
}

export type EventName = keyof EventMap;

export type EventPayload<N extends EventName> = EventMap[N];

export interface DomainEvent<N extends EventName = EventName> {
  id: string;
  name: N;
  payload: EventPayload<N>;
  occurredAt: string;
  actorUserId: string | null;
  aggregateType: string | null;
  aggregateId: string | null;
}

export interface PublishOptions {
  actorUserId?: string | null;
  aggregateType?: string | null;
  aggregateId?: string | null;
}

/** Handler signature used by modules and plugins. Handlers must be idempotent. */
export type EventHandlerFn<N extends EventName = EventName> = (
  event: DomainEvent<N>,
) => Promise<void>;
