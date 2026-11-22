/**
 * Runtime contract between the core and an installed plugin.
 *
 * A plugin package exports a PluginDefinition created with definePlugin(). When the plugin is
 * installed and enabled, the core calls register() with a PluginContext and wires the returned
 * notification channels and event handlers into its registries.
 */

import type { EventHandlerFn, EventName, EventPayload, PublishOptions } from './events.js';
import type { ModuleManifest, SettingValue } from './manifest.js';
import type { NotificationChannel } from './notifications.js';
import type { PluginPaymentProvider } from './payments.js';

export interface PluginLogger {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export interface PluginSettingsReader {
  /** Returns the current value of a setting declared in the plugin manifest. */
  get<T extends SettingValue = SettingValue>(key: string): Promise<T>;
}

export interface PluginEventPublisher {
  publish<N extends EventName>(
    name: N,
    payload: EventPayload<N>,
    options?: PublishOptions,
  ): Promise<void>;
}

export interface PluginContext {
  manifest: ModuleManifest;
  settings: PluginSettingsReader;
  events: PluginEventPublisher;
  logger: PluginLogger;
}

export type PluginEventHandlers = { [N in EventName]?: EventHandlerFn<N> };

export interface PluginRegistration {
  notificationChannels?: NotificationChannel[];
  eventHandlers?: PluginEventHandlers;
  /** Ways to pay at checkout (payment-provider plugins). */
  paymentProviders?: PluginPaymentProvider[];
}

export interface PluginDefinition {
  manifest: ModuleManifest;
  register(context: PluginContext): PluginRegistration | Promise<PluginRegistration>;
}
