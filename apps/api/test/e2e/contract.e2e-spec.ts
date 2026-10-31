import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { DiscoveryService, Reflector } from '@nestjs/core';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { IS_PUBLIC_KEY, REQUIRED_PERMISSIONS_KEY } from '../../src/core/authz/decorators.js';
import { MODULE_SCOPE_KEY } from '../../src/core/modules/module-scope.decorator.js';
import { ModuleRegistry } from '../../src/core/modules/module-registry.service.js';
import { Prisma } from '../../src/generated/prisma/client.js';
import { createTestApp, type TestContext } from '../helpers/test-app.js';

interface DiscoveredRoute {
  moduleKey: string | undefined;
  method: string;
  path: string;
  permission: string | undefined;
  public: boolean;
}

function joinPath(...parts: Array<string | undefined>): string {
  const joined = parts
    .filter((p): p is string => Boolean(p) && p !== '/')
    .map((p) => p.replace(/^\/+|\/+$/g, ''))
    .join('/');
  return `/${joined}`;
}

describe('Contracts', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx.close();
  });

  function discoverRoutes(): DiscoveredRoute[] {
    const discovery = ctx.app.get(DiscoveryService);
    const reflector = ctx.app.get(Reflector);
    const routes: DiscoveredRoute[] = [];
    for (const wrapper of discovery.getControllers()) {
      const cls = wrapper.metatype as new (...args: unknown[]) => unknown;
      if (!cls) continue;
      const base = Reflect.getMetadata(PATH_METADATA, cls) as string | undefined;
      const moduleKey = reflector.get<string | undefined>(MODULE_SCOPE_KEY, cls);
      for (const name of Object.getOwnPropertyNames(cls.prototype)) {
        const handler = cls.prototype[name] as object;
        if (name === 'constructor' || typeof handler !== 'function') continue;
        const methodValue = Reflect.getMetadata(METHOD_METADATA, handler) as
          RequestMethod | undefined;
        if (methodValue === undefined) continue;
        const permissions = reflector.getAllAndOverride<string[] | undefined>(
          REQUIRED_PERMISSIONS_KEY,
          [handler as () => void, cls],
        );
        routes.push({
          moduleKey,
          method: RequestMethod[methodValue],
          path: joinPath(base, Reflect.getMetadata(PATH_METADATA, handler) as string),
          permission: permissions?.[0],
          public: Boolean(
            reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [handler as () => void, cls]),
          ),
        });
      }
    }
    return routes;
  }

  it('every controller belongs to a module', () => {
    const orphaned = discoverRoutes().filter((r) => !r.moduleKey);
    expect(orphaned).toEqual([]);
  });

  it('module manifests list exactly the routes the controllers serve, with matching access rules', () => {
    const registry = ctx.app.get(ModuleRegistry);
    const actual = discoverRoutes()
      .map(
        (r) =>
          `${r.moduleKey} ${r.method} ${r.path} perm=${r.permission ?? '-'} public=${r.public}`,
      )
      .sort();
    const declared = registry
      .list()
      .flatMap((m) =>
        m.routes.map(
          (r) =>
            `${m.key} ${r.method} ${r.path} perm=${r.permission ?? '-'} public=${Boolean(r.public)}`,
        ),
      )
      .sort();
    expect(actual).toEqual(declared);
  });

  it('serves the OpenAPI document under /v1', async () => {
    const res = await ctx.http.get('/v1/docs-json').expect(200);
    expect(res.body.openapi).toMatch(/^3\./);
    expect(Object.keys(res.body.paths)).toContain('/v1/auth/otp/request');
    expect(res.body.components.securitySchemes.bearer).toBeDefined();
  });

  it('every Prisma model can be read from the migrated database (schema and migrations agree)', async () => {
    const checked: string[] = [];
    for (const model of Object.values(Prisma.ModelName)) {
      const delegateName = model.charAt(0).toLowerCase() + model.slice(1);
      const delegate = (
        ctx.db as unknown as Record<string, { findFirst: (args: object) => Promise<unknown> }>
      )[delegateName];
      // Selecting every scalar column fails if a column is missing or has an incompatible type.
      await delegate!.findFirst({});
      checked.push(model);
    }
    expect(checked.length).toBe(Object.keys(Prisma.ModelName).length);
  });

  it('every table has a UUID id, created_at, updated_at and deleted_at', async () => {
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try {
      const { rows } = await client.query<{
        table_name: string;
        column_name: string;
        data_type: string;
      }>(`
        SELECT table_name, column_name, data_type FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name <> '_prisma_migrations'`);
      const tables = new Map<string, Map<string, string>>();
      for (const row of rows) {
        const columns = tables.get(row.table_name) ?? new Map<string, string>();
        columns.set(row.column_name, row.data_type);
        tables.set(row.table_name, columns);
      }
      expect(tables.size).toBeGreaterThan(0);
      for (const [table, columns] of tables) {
        expect(columns.get('id'), `${table}.id`).toBe('uuid');
        expect(columns.get('created_at'), `${table}.created_at`).toBe('timestamp with time zone');
        expect(columns.get('updated_at'), `${table}.updated_at`).toBe('timestamp with time zone');
        expect(columns.get('deleted_at'), `${table}.deleted_at`).toBe('timestamp with time zone');
      }
      const registry = ctx.app.get(ModuleRegistry);
      const declared = registry
        .list()
        .flatMap((m) => m.tables)
        .sort();
      expect([...tables.keys()].sort()).toEqual(declared);
    } finally {
      await client.end();
    }
  });
});
