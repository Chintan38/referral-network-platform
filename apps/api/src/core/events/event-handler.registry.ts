import { Injectable, OnModuleInit } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';
import type { DomainEvent, EventHandlerFn, EventName } from '@rnp/plugin-sdk';
import { ModuleRegistry } from '../modules/module-registry.service.js';
import { EVENT_HANDLERS_KEY, type EventHandlerMetadata } from './handles-event.decorator.js';

export interface RegisteredHandler {
  consumer: string;
  moduleKey: string;
  event: EventName;
  invoke: (event: DomainEvent) => Promise<void>;
}

const CONSUMER_PATTERN = /^[a-z][a-z0-9-]*\.[a-z0-9-]+$/;

/** Collects @HandlesEvent methods from all providers at startup. */
@Injectable()
export class EventHandlerRegistry implements OnModuleInit {
  private readonly byConsumer = new Map<string, RegisteredHandler>();
  private readonly byEvent = new Map<string, RegisteredHandler[]>();

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly modules: ModuleRegistry,
  ) {}

  onModuleInit(): void {
    for (const wrapper of this.discovery.getProviders()) {
      const instance = wrapper.instance as Record<string | symbol, unknown> | undefined;
      if (!instance || typeof instance !== 'object') continue;
      const metadata: Array<EventHandlerMetadata & { method: string | symbol }> | undefined =
        Reflect.getMetadata(EVENT_HANDLERS_KEY, instance.constructor);
      if (!metadata) continue;
      for (const entry of metadata) {
        const method = instance[entry.method];
        if (typeof method !== 'function') continue;
        this.register(entry.consumer, entry.event, (event) =>
          (method as (e: DomainEvent) => Promise<void>).call(instance, event),
        );
      }
    }
  }

  /** Registers a handler. Also used for plugin handlers that are not Nest providers. */
  register<N extends EventName>(consumer: string, event: N, fn: EventHandlerFn<N>): void {
    if (!CONSUMER_PATTERN.test(consumer)) {
      throw new Error(`Consumer id "${consumer}" must look like <moduleKey>.<name>`);
    }
    if (this.byConsumer.has(consumer))
      throw new Error(`Consumer "${consumer}" is registered twice`);
    const moduleKey = consumer.slice(0, consumer.indexOf('.'));
    const manifest = this.modules.get(moduleKey);
    if (!manifest)
      throw new Error(`Consumer "${consumer}" belongs to unknown module "${moduleKey}"`);
    if (!manifest.events.handles.includes(event)) {
      throw new Error(
        `Module "${moduleKey}" must list "${event}" in events.handles of its manifest`,
      );
    }
    const handler: RegisteredHandler = {
      consumer,
      moduleKey,
      event,
      invoke: fn as (event: DomainEvent) => Promise<void>,
    };
    this.byConsumer.set(consumer, handler);
    this.byEvent.set(event, [...(this.byEvent.get(event) ?? []), handler]);
  }

  get(consumer: string): RegisteredHandler | undefined {
    return this.byConsumer.get(consumer);
  }

  forEvent(event: string): RegisteredHandler[] {
    return this.byEvent.get(event) ?? [];
  }

  all(): RegisteredHandler[] {
    return [...this.byConsumer.values()];
  }
}
