import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { defineModule, type DomainEvent } from '@rnp/plugin-sdk';
import {
  HandlesEvent,
  ModuleRegistry,
  ModuleScope,
  RequirePermission,
  SettingsService,
} from '../../src/core/index.js';

/** A small optional module used to test enable/disable, events and UI extensions. */
export const demoManifest = defineModule({
  key: 'demo',
  name: 'Demo',
  version: '1.0.0',
  description: 'Test fixture module',
  kind: 'module',
  required: false,
  enabledByDefault: true,
  dependencies: [{ key: 'core', minVersion: '0.1.0' }],
  permissions: [{ key: 'demo.use', description: 'Use the demo module', defaultRoles: ['USER'] }],
  routes: [{ method: 'GET', path: '/demo/ping', permission: 'demo.use', description: 'Ping' }],
  ui: [
    {
      id: 'demo.menu',
      slot: 'menu',
      label: 'Demo',
      href: '/demo',
      permission: 'demo.use',
      order: 50,
    },
    { id: 'demo.widget', slot: 'dashboardWidget', label: 'Demo widget', component: 'demo.widget' },
  ],
  settings: [
    { key: 'demo.fail_handler', label: 'Make the handler fail', type: 'boolean', default: false },
  ],
  migrations: [],
  tables: [],
  events: { emits: [], handles: ['user.registered'] },
  messageTemplates: [],
});

@Injectable()
export class DemoHandlers {
  readonly seen: string[] = [];

  constructor(private readonly settings: SettingsService) {}

  @HandlesEvent('user.registered', 'demo.record-registration')
  async onRegistered(event: DomainEvent<'user.registered'>): Promise<void> {
    if (await this.settings.getBoolean('demo.fail_handler'))
      throw new Error('demo handler failure');
    this.seen.push(event.payload.email);
  }
}

@ModuleScope('demo')
@Controller('demo')
export class DemoController {
  @RequirePermission('demo.use')
  @Get('ping')
  ping() {
    return { pong: true };
  }
}

@Module({ controllers: [DemoController], providers: [DemoHandlers] })
export class DemoModule {
  constructor(registry: ModuleRegistry) {
    registry.register(demoManifest);
  }
}
