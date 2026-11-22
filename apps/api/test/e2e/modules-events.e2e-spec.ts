import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DemoHandlers, DemoModule } from '../fixtures/demo.module.js';
import { createTestApp, waitFor, type SignedIn, type TestContext } from '../helpers/test-app.js';

describe('Module registry and event bus', () => {
  let ctx: TestContext;
  let root: SignedIn;
  let member: SignedIn;

  const as = (user: SignedIn) => ({ authorization: `Bearer ${user.accessToken}` });

  beforeAll(async () => {
    ctx = await createTestApp([DemoModule]);
    await ctx.settings.update({ 'events.max_attempts': 2, 'events.backoff_ms': 100 }, null);
    root = await ctx.signInAsSuperAdmin('root@example.com');
    member = await ctx.signIn('member@example.com');
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('syncs manifests: modules, permissions for default roles, settings and templates', async () => {
    const modules = await ctx.db.systemModule.findMany({ orderBy: { key: 'asc' } });
    expect(modules.map((m) => [m.key, m.enabled])).toEqual([
      ['admin', true],
      ['ads', false],
      ['analytics', true],
      ['auth', true],
      ['cards', true],
      ['core', true],
      ['demo', true],
      ['groups', true],
      ['hello-world', true],
      ['masterdata', true],
      ['network', true],
      ['payments', true],
      ['points', true],
      ['profiles', true],
      ['testimonials', true],
    ]);
    const demoPermission = await ctx.db.rolePermission.findMany({
      where: { permission: { key: 'demo.use' } },
      select: { role: { select: { key: true } } },
    });
    expect(demoPermission.map((rp) => rp.role.key).sort()).toEqual(['SUPER_ADMIN', 'USER']);
    expect(await ctx.db.setting.count({ where: { moduleKey: 'demo' } })).toBe(1);
    expect(await ctx.db.messageTemplate.count({ where: { key: 'auth.otp' } })).toBe(1);
  });

  it('delivers events to module handlers through the outbox', async () => {
    const handlers = ctx.app.get(DemoHandlers);
    await waitFor(() => handlers.seen.includes('member@example.com'), 'demo handler call');
    // The delivery is marked SUCCEEDED just after the handler returns.
    const consumption = await waitFor(
      () =>
        ctx.db.eventConsumption.findFirst({
          where: {
            consumer: 'demo.record-registration',
            status: 'SUCCEEDED',
            event: { payload: { path: ['email'], equals: 'member@example.com' } },
          },
        }),
      'successful delivery',
    );
    expect(consumption.status).toBe('SUCCEEDED');
  });

  it('shows module UI extensions only to users with the permission', async () => {
    const res = await ctx.http.get('/v1/ui/extensions').set(as(member)).expect(200);
    expect(res.body.slots.menu.map((m: { id: string }) => m.id)).toEqual([
      'core.dashboard',
      'network.connections',
      'network.asks',
      'network.requests',
      'network.chats',
      'network.explore',
      'demo.menu',
      'network.browse',
      'points.my-points',
      'testimonials.mine',
      'cards.my-card',
      'profiles.directory',
      'groups.spaces',
      'profiles.member-connections',
      'profiles.my-profile',
      'hello-world.menu',
      'core.notifications',
      'payments.billing',
    ]);
    expect(res.body.slots.adminPage).toEqual([]);
    expect(res.body.slots.settingsPage.map((m: { id: string }) => m.id)).toEqual([
      'core.profile',
      'profiles.privacy',
      'auth.sessions',
      'admin.support',
    ]);
  });

  it('disabling a module hides its routes, menus and event handlers without deleting data', async () => {
    await ctx.http.get('/v1/demo/ping').set(as(member)).expect(200);

    const required = await ctx.http
      .patch('/v1/admin/modules/auth')
      .set(as(root))
      .send({ enabled: false })
      .expect(409);
    expect(required.body.code).toBe('MODULE_REQUIRED');

    const toggled = await ctx.http
      .patch('/v1/admin/modules/demo')
      .set(as(root))
      .send({ enabled: false })
      .expect(200);
    expect(toggled.body.items.find((m: { key: string }) => m.key === 'demo')).toMatchObject({
      enabled: false,
      active: false,
    });

    await ctx.http.get('/v1/demo/ping').set(as(member)).expect(404);
    const ui = await ctx.http.get('/v1/ui/extensions').set(as(member)).expect(200);
    expect(ui.body.slots.menu.map((m: { id: string }) => m.id)).not.toContain('demo.menu');
    expect(ui.body.slots.dashboardWidget.map((m: { id: string }) => m.id)).not.toContain(
      'demo.widget',
    );

    await ctx.signIn('while-disabled@example.com');
    const registered = await waitFor(
      () =>
        ctx.db.eventOutbox.findFirst({
          where: {
            name: 'user.registered',
            status: 'DISPATCHED',
            payload: { path: ['email'], equals: 'while-disabled@example.com' },
          },
        }),
      'event dispatched',
    );
    expect(
      await ctx.db.eventConsumption.count({
        where: { eventId: registered.id, consumer: 'demo.record-registration' },
      }),
    ).toBe(0);
    expect(await ctx.db.setting.count({ where: { moduleKey: 'demo' } })).toBe(1);

    await ctx.http
      .patch('/v1/admin/modules/demo')
      .set(as(root))
      .send({ enabled: true })
      .expect(200);
    await ctx.http.get('/v1/demo/ping').set(as(member)).expect(200);

    const audit = await ctx.db.auditLog.findMany({
      where: { entityType: 'module', entityId: 'demo' },
    });
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(['module.disabled', 'module.enabled']),
    );
  });

  it('retries failing handlers, marks them FAILED and lets an admin retry', async () => {
    await ctx.settings.update({ 'demo.fail_handler': true }, null);
    await ctx.signIn('fails@example.com');

    const failed = await waitFor(
      () =>
        ctx.db.eventConsumption.findFirst({
          where: {
            consumer: 'demo.record-registration',
            status: 'FAILED',
            event: { payload: { path: ['email'], equals: 'fails@example.com' } },
          },
        }),
      'failed consumption',
      15_000,
    );
    expect(failed.attempts).toBe(2);
    expect(failed.lastError).toBe('demo handler failure');

    const list = await ctx.http
      .get('/v1/admin/events/consumptions')
      .query({ status: 'FAILED' })
      .set(as(root))
      .expect(200);
    expect(list.body.items[0]).toMatchObject({ id: failed.id, event: { name: 'user.registered' } });
    expect(list.body.counts.FAILED).toBe(1);

    await ctx.settings.update({ 'demo.fail_handler': false }, null);
    await ctx.http
      .post(`/v1/admin/events/consumptions/${failed.id}/retry`)
      .set(as(root))
      .expect(202);
    await waitFor(
      async () =>
        (await ctx.db.eventConsumption.findUnique({ where: { id: failed.id } }))?.status ===
        'SUCCEEDED',
      'retried consumption',
    );
    expect(ctx.app.get(DemoHandlers).seen).toContain('fails@example.com');

    const again = await ctx.http
      .post(`/v1/admin/events/consumptions/${failed.id}/retry`)
      .set(as(root))
      .expect(409);
    expect(again.body.code).toBe('NOT_RETRYABLE');
  });

  it('loads the hello-world plugin and hides its menu item, widget and setting when disabled', async () => {
    const modules = await ctx.http.get('/v1/admin/modules').set(as(root)).expect(200);
    expect(modules.body.items.find((m: { key: string }) => m.key === 'hello-world')).toMatchObject({
      kind: 'plugin',
      pluginType: 'ui-extension',
      enabled: true,
    });

    const ids = async () => {
      const res = await ctx.http.get('/v1/ui/extensions').set(as(member)).expect(200);
      return [...res.body.slots.menu, ...res.body.slots.dashboardWidget].map(
        (e: { id: string }) => e.id,
      );
    };
    expect(await ids()).toEqual(expect.arrayContaining(['hello-world.menu', 'hello-world.widget']));
    const pub = await ctx.http.get('/v1/settings/public').expect(200);
    expect(pub.body['hello-world.greeting']).toBe('Hello');

    await ctx.http
      .patch('/v1/admin/modules/hello-world')
      .set(as(root))
      .send({ enabled: false })
      .expect(200);
    expect((await ids()).filter((id) => id.startsWith('hello-world.'))).toEqual([]);
    const hidden = await ctx.http.get('/v1/settings/public').expect(200);
    expect(hidden.body).not.toHaveProperty('hello-world.greeting');

    await ctx.http
      .patch('/v1/admin/modules/hello-world')
      .set(as(root))
      .send({ enabled: true })
      .expect(200);
    expect(await ids()).toEqual(expect.arrayContaining(['hello-world.menu', 'hello-world.widget']));
  });

  it('lists modules with versions, dependencies and dependents', async () => {
    const res = await ctx.http.get('/v1/admin/modules').set(as(root)).expect(200);
    const core = res.body.items.find((m: { key: string }) => m.key === 'core');
    expect(core).toMatchObject({ version: '0.1.0', required: true, active: true });
    expect(core.dependents.sort()).toEqual([
      'admin',
      'ads',
      'analytics',
      'auth',
      'cards',
      'demo',
      'groups',
      'hello-world',
      'masterdata',
      'network',
      'payments',
      'points',
      'profiles',
      'testimonials',
    ]);
    await ctx.http.get('/v1/admin/modules').set(as(member)).expect(403);
  });
});
