import type { EventName } from '@rnp/plugin-sdk';

export const EVENT_HANDLERS_KEY = 'rnp:event-handlers';

export interface EventHandlerMetadata {
  event: EventName;
  /** Unique consumer id `<moduleKey>.<name>`, for example `auth.revoke-sessions-on-block`. */
  consumer: string;
}

/**
 * Subscribes a provider method to a domain event.
 * The method receives a DomainEvent and must be idempotent: failed deliveries are retried.
 */
export function HandlesEvent(event: EventName, consumer: string): MethodDecorator {
  return (target, propertyKey) => {
    const existing: Array<EventHandlerMetadata & { method: string | symbol }> =
      Reflect.getMetadata(EVENT_HANDLERS_KEY, target.constructor) ?? [];
    Reflect.defineMetadata(
      EVENT_HANDLERS_KEY,
      [...existing, { event, consumer, method: propertyKey }],
      target.constructor,
    );
  };
}
