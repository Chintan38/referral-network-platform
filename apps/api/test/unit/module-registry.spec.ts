import { defineModule, type ModuleManifest } from '@rnp/plugin-sdk';
import { describe, expect, it } from 'vitest';
import type { Db } from '../../src/core/database/prisma.js';
import { ModuleRegistry } from '../../src/core/modules/module-registry.service.js';

function manifest(key: string, overrides: Partial<ModuleManifest> = {}) {
  return defineModule({
    key,
    name: key,
    version: '1.0.0',
    description: key,
    kind: key === 'core' ? 'core' : 'module',
    required: key === 'core',
    enabledByDefault: true,
    dependencies: [],
    permissions: [],
    routes: [],
    ui: [],
    settings: [],
    migrations: [],
    tables: [],
    events: { emits: [], handles: [] },
    messageTemplates: [],
    ...overrides,
  });
}

function registryWith(flags: Record<string, boolean>): ModuleRegistry {
  const db = {
    systemModule: {
      findMany: async () => Object.entries(flags).map(([key, enabled]) => ({ key, enabled })),
    },
  } as unknown as Db;
  return new ModuleRegistry(db);
}

describe('ModuleRegistry', () => {
  it('rejects duplicate modules, permissions and settings', () => {
    const registry = registryWith({});
    registry.register(manifest('core'));
    expect(() => registry.register(manifest('core'))).toThrow('already registered');

    registry.register(
      manifest('groups', {
        permissions: [{ key: 'group.manage', description: 'x', defaultRoles: ['ADMIN'] }],
      }),
    );
    expect(() =>
      registry.register(
        manifest('points', {
          permissions: [{ key: 'group.manage', description: 'x', defaultRoles: ['ADMIN'] }],
        }),
      ),
    ).toThrow('already declared by "groups"');
  });

  it('reports missing dependencies and versions that are too old', () => {
    const registry = registryWith({});
    registry.register(manifest('core', { version: '0.1.0' }));
    registry.register(
      manifest('network', {
        dependencies: [{ key: 'core', minVersion: '1.0.0' }, { key: 'groups' }],
      }),
    );
    expect(registry.dependencyProblems()).toEqual([
      '"network" needs "core" >= 1.0.0, found 0.1.0',
      '"network" depends on missing module "groups"',
    ]);
  });

  it('treats a module as active only when it and its dependencies are enabled', async () => {
    const registry = registryWith({ core: false, groups: false, points: true });
    registry.register(manifest('core'));
    registry.register(manifest('groups', { dependencies: [{ key: 'core' }] }));
    registry.register(manifest('points', { dependencies: [{ key: 'groups' }] }));
    registry.register(manifest('cards', { enabledByDefault: false }));

    expect(await registry.isEnabled('core')).toBe(true); // required modules ignore the flag
    expect(await registry.isEnabled('groups')).toBe(false);
    expect(await registry.isFlaggedEnabled('points')).toBe(true);
    expect(await registry.isEnabled('points')).toBe(false);
    expect(await registry.isEnabled('cards')).toBe(false); // no row yet: enabledByDefault
    expect(await registry.isEnabled('unknown')).toBe(false);
    expect([...(await registry.enabledKeys())]).toEqual(['core']);
  });

  it('lists the core module first', () => {
    const registry = registryWith({});
    registry.register(manifest('auth'));
    registry.register(manifest('core'));
    registry.register(manifest('admin'));
    expect(registry.list().map((m) => m.key)).toEqual(['core', 'admin', 'auth']);
  });
});
