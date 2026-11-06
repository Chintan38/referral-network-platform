import { definePlugin, type NotificationChannel, type PluginDefinition } from '@rnp/plugin-sdk';
import { describe, expect, it, vi } from 'vitest';
import type { EventBus } from '../../src/core/events/event-bus.service.js';
import type { EventHandlerRegistry } from '../../src/core/events/event-handler.registry.js';
import type { ModuleRegistry } from '../../src/core/modules/module-registry.service.js';
import { NotificationChannelRegistry } from '../../src/core/notifications/notification-channel.registry.js';
import { PluginHost } from '../../src/core/plugins/plugin-host.service.js';
import type { SettingsService } from '../../src/core/settings/settings.service.js';

function samplePlugin(sent: string[]): PluginDefinition {
  const channel: NotificationChannel = {
    key: 'SMS',
    label: 'Test SMS',
    isConfigured: async () => true,
    send: async (message) => {
      sent.push(message.text);
      return { providerMessageId: null };
    },
  };
  return definePlugin({
    manifest: {
      key: 'sample',
      name: 'Sample',
      version: '1.0.0',
      description: 'Test plugin',
      kind: 'plugin',
      pluginType: 'notification-channel',
      required: false,
      enabledByDefault: true,
      dependencies: [],
      permissions: [],
      routes: [],
      ui: [],
      settings: [{ key: 'sample.token', label: 'Token', type: 'string', default: 'abc' }],
      migrations: [],
      tables: [],
      events: { emits: [], handles: ['user.registered'] },
      messageTemplates: [],
    },
    async register(context) {
      expect(await context.settings.get('sample.token')).toBe('abc');
      await expect(context.settings.get('core.secret')).rejects.toThrow(/did not declare/);
      return {
        notificationChannels: [channel],
        eventHandlers: { 'user.registered': async () => undefined },
      };
    },
  });
}

function setup(enabled: { value: boolean }) {
  const registry = {
    register: vi.fn(),
    isEnabled: vi.fn(async () => enabled.value),
  };
  const settings = { get: vi.fn(async () => 'abc') };
  const handlers = { register: vi.fn() };
  const channels = new NotificationChannelRegistry();
  const host = new PluginHost(
    registry as unknown as ModuleRegistry,
    settings as unknown as SettingsService,
    {} as EventBus,
    handlers as unknown as EventHandlerRegistry,
    channels,
  );
  return { host, registry, handlers, channels };
}

describe('PluginHost', () => {
  it('registers the manifest and wires channels and event handlers', async () => {
    const enabled = { value: true };
    const sent: string[] = [];
    const { host, registry, handlers, channels } = setup(enabled);
    const plugin = samplePlugin(sent);

    host.install(plugin);
    expect(registry.register).toHaveBeenCalledWith(plugin.manifest);
    await host.onModuleInit();

    expect(handlers.register).toHaveBeenCalledWith(
      'sample.user-registered',
      'user.registered',
      expect.any(Function),
    );
    const sms = channels.get('SMS')!;
    const message = { text: 'hi' } as Parameters<NotificationChannel['send']>[0];
    await sms.send(message);
    expect(sent).toEqual(['hi']);

    enabled.value = false;
    expect(await sms.isConfigured()).toBe(false);
    await expect(sms.send(message)).rejects.toThrow(/disabled/);
    expect(sent).toEqual(['hi']);
  });

  it('refuses manifests that are not valid plugins', () => {
    const { host } = setup({ value: true });
    const plugin = samplePlugin([]);
    expect(() =>
      host.install({ ...plugin, manifest: { ...plugin.manifest, kind: 'module' } }),
    ).toThrow(/kind must be "plugin"/);
    expect(() =>
      host.install({ ...plugin, manifest: { ...plugin.manifest, version: '1' } }),
    ).toThrow(/version/);
  });
});
