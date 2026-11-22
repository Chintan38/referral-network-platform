import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import {
  ManifestValidationError,
  validateManifest,
  type EventName,
  type ModuleManifest,
  type NotificationChannel,
  type PluginContext,
  type PluginDefinition,
  type PluginPaymentProvider,
  type SettingValue,
} from '@rnp/plugin-sdk';
import { EventBus } from '../events/event-bus.service.js';
import { EventHandlerRegistry } from '../events/event-handler.registry.js';
import { ModuleRegistry } from '../modules/module-registry.service.js';
import { NotificationChannelRegistry } from '../notifications/notification-channel.registry.js';
import { SettingsService } from '../settings/settings.service.js';

/**
 * Loads plugins that ship with the build (see src/plugins). install() registers the manifest
 * like a built-in module, so the Super Admin can enable and disable the plugin and its UI
 * extensions, permissions, settings and templates are synced at boot. On init the host calls
 * the plugin's register() and wires the returned notification channels and event handlers.
 *
 * Installing and uninstalling plugins at runtime (with migrations) is a later phase.
 */
@Injectable()
export class PluginHost implements OnModuleInit {
  private readonly logger = new Logger(PluginHost.name);
  private readonly plugins: PluginDefinition[] = [];
  private readonly payment: Array<{ pluginKey: string; provider: PluginPaymentProvider }> = [];

  constructor(
    private readonly registry: ModuleRegistry,
    private readonly settings: SettingsService,
    private readonly events: EventBus,
    private readonly handlers: EventHandlerRegistry,
    private readonly channels: NotificationChannelRegistry,
  ) {}

  /** Registers a plugin manifest. Call from a module constructor, before the app initializes. */
  install(plugin: PluginDefinition): void {
    const { manifest } = plugin;
    const problems = validateManifest(manifest);
    if (manifest.kind !== 'plugin') problems.push('kind must be "plugin"');
    if (problems.length > 0) throw new ManifestValidationError(manifest.key, problems);
    this.registry.register(manifest);
    this.plugins.push(plugin);
  }

  installed(): readonly PluginDefinition[] {
    return this.plugins;
  }

  /** Payment providers returned by plugins, for the payments module to offer at checkout. */
  paymentProviders(): ReadonlyArray<{ pluginKey: string; provider: PluginPaymentProvider }> {
    return this.payment;
  }

  /** Whether a plugin is switched on (its providers are offered only then). */
  isEnabled(pluginKey: string): Promise<boolean> {
    return this.registry.isEnabled(pluginKey);
  }

  async onModuleInit(): Promise<void> {
    for (const plugin of this.plugins) {
      const key = plugin.manifest.key;
      const registration = await plugin.register(this.contextFor(plugin.manifest));
      for (const channel of registration.notificationChannels ?? []) {
        this.channels.register(this.gateChannel(key, channel));
      }
      for (const [event, handler] of Object.entries(registration.eventHandlers ?? {})) {
        if (!handler) continue;
        this.handlers.register(
          `${key}.${event.replace(/[^a-z0-9-]/g, '-')}`,
          event as EventName,
          handler as Parameters<EventHandlerRegistry['register']>[2],
        );
      }
      for (const provider of registration.paymentProviders ?? []) {
        if (
          provider.key !== key &&
          !provider.key.startsWith(`${key}.`) &&
          !provider.key.startsWith(`${key}-`)
        ) {
          throw new Error(
            `Payment provider "${provider.key}" of plugin "${key}" must start with the plugin key`,
          );
        }
        this.payment.push({ pluginKey: key, provider });
      }
      this.logger.log(`Plugin ${key}@${plugin.manifest.version} loaded`);
    }
  }

  private contextFor(manifest: ModuleManifest): PluginContext {
    const declared = new Set(manifest.settings.map((s) => s.key));
    const logger = new Logger(`plugin:${manifest.key}`);
    return {
      manifest,
      settings: {
        get: async <T extends SettingValue = SettingValue>(key: string): Promise<T> => {
          if (!declared.has(key)) {
            throw new Error(`Plugin "${manifest.key}" did not declare setting "${key}"`);
          }
          return this.settings.get<T>(key);
        },
      },
      events: {
        publish: async (name, payload, options) => {
          await this.events.publish(null, name, payload, options);
        },
      },
      logger: {
        info: (message, meta) => logger.log(meta ? `${message} ${JSON.stringify(meta)}` : message),
        warn: (message, meta) => logger.warn(meta ? `${message} ${JSON.stringify(meta)}` : message),
        error: (message, meta) =>
          logger.error(meta ? `${message} ${JSON.stringify(meta)}` : message),
      },
    };
  }

  /** A disabled plugin's channel reports itself as not configured and refuses to send. */
  private gateChannel(moduleKey: string, channel: NotificationChannel): NotificationChannel {
    const registry = this.registry;
    return {
      key: channel.key,
      label: channel.label,
      async isConfigured() {
        return (await registry.isEnabled(moduleKey)) && channel.isConfigured();
      },
      async send(message) {
        if (!(await registry.isEnabled(moduleKey))) {
          throw new Error(`Plugin "${moduleKey}" is disabled`);
        }
        return channel.send(message);
      },
    };
  }
}
