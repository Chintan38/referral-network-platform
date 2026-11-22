import { Module } from '@nestjs/common';
import { definePlugin } from '@rnp/plugin-sdk';
import type { AdsReport, AdView, MasterLookups, OrderView, QuoteView, ServedAd } from '@rnp/shared';
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PluginHost } from '../../src/core/index.js';
import { RolesService } from '../../src/core/users/roles.service.js';
import { AdsServingService } from '../../src/modules/ads/ads-serving.service.js';
import { MasterDataService } from '../../src/modules/masterdata/masterdata.service.js';
import { PlansService } from '../../src/modules/payments/plans.service.js';
import { createTestApp, type SignedIn, type TestContext } from '../helpers/test-app.js';

const DEMOPAY_SECRET = 'demopay-test-secret';

/** A payment-provider plugin: redirects to its payment page and confirms by signed callback. */
const demoPay = definePlugin({
  manifest: {
    key: 'demopay',
    name: 'DemoPay',
    version: '1.0.0',
    description: 'Test payment provider plugin.',
    kind: 'plugin',
    pluginType: 'payment-provider',
    required: false,
    enabledByDefault: true,
    dependencies: [{ key: 'core', minVersion: '0.1.0' }],
    permissions: [],
    routes: [],
    ui: [],
    settings: [],
    migrations: [],
    tables: [],
    events: { emits: [], handles: [] },
    messageTemplates: [],
  },
  register: () => ({
    paymentProviders: [
      {
        key: 'demopay',
        label: 'DemoPay wallet',
        description: 'Pay with DemoPay',
        isAvailable: async () => true,
        createOrder: async (order) => ({
          next: {
            type: 'redirect',
            url: `https://pay.example/checkout/${order.number}?back=${encodeURIComponent(order.returnUrl)}`,
          },
          providerRef: `dp_${order.number}`,
        }),
        nextAction: async (order) => ({
          type: 'redirect',
          url: `https://pay.example/checkout/${order.number}`,
        }),
        handleCallback: async ({ headers, rawBody }) => {
          const signature = createHmac('sha256', DEMOPAY_SECRET)
            .update(rawBody ?? Buffer.alloc(0))
            .digest('hex');
          if (!rawBody || headers['x-demopay-signature'] !== signature)
            return { status: 'ignored' };
          const body = JSON.parse(rawBody.toString('utf8')) as {
            ref: string;
            id: string;
            amount: number;
            state: string;
          };
          if (body.state !== 'captured') return { status: 'ignored' };
          return {
            status: 'paid',
            providerRef: body.ref,
            reference: body.id,
            amountPaise: body.amount,
          };
        },
      },
    ],
  }),
});

@Module({})
class DemoPayPluginModule {
  constructor(host: PluginHost) {
    host.install(demoPay);
  }
}

const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)';

describe('Phase 8 part 3: ads behind a flag, and payment-provider plugins', () => {
  let ctx: TestContext;
  let root: SignedIn;
  let admin: SignedIn;
  let member: SignedIn;
  let lookups: MasterLookups;
  let advertiserId: string;
  let openAd: AdView;
  let localAd: AdView;
  const as = (user: SignedIn) => ({ authorization: `Bearer ${user.accessToken}` });
  const serve = (headers: Record<string, string>, placement = 'dashboard') =>
    ctx.http
      .get(`/v1/public/ads?placement=${placement}`)
      .set(headers)
      .expect(200)
      .then((r) => r.body.items as ServedAd[]);
  const guest = (n: number) => ({ 'user-agent': `${PHONE} guest-${n}` });

  beforeAll(async () => {
    ctx = await createTestApp([DemoPayPluginModule]);
    await ctx.app.get(MasterDataService).seedReferenceData();
    await ctx.app.get(PlansService).seedDefaults();
    root = await ctx.signInAsSuperAdmin('root@example.com');
    admin = await ctx.signIn('admin@example.com');
    await ctx.app.get(RolesService).grant(admin.userId, 'ADMIN', null);
    member = await ctx.signIn('member@example.com');
    lookups = (await ctx.http.get('/v1/master/lookups').expect(200)).body;
  });

  afterAll(async () => {
    await ctx.close();
  });

  describe('ads', () => {
    it('are off until a super admin switches the module on', async () => {
      await ctx.http.get('/v1/public/ads?placement=dashboard').expect(404);
      await ctx.http.get('/v1/admin/ads').set(as(admin)).expect(404);
      await ctx.http
        .patch('/v1/admin/modules/ads')
        .set(as(root))
        .send({ enabled: true })
        .expect(200);
      expect(await serve(guest(0))).toEqual([]);
    });

    it('lets admins manage advertisers, ads and placements; members cannot', async () => {
      await ctx.http.get('/v1/admin/ads').set(as(member)).expect(403);
      const advertisers = await ctx.http
        .post('/v1/admin/ad-advertisers')
        .set(as(admin))
        .send({ name: 'Mehta Exports', contactEmail: 'ads@mehta.example' })
        .expect(201);
      advertiserId = advertisers.body.items[0].id;
      const base = {
        advertiserId,
        targetUrl: 'https://mehta.example/offer',
        placements: ['dashboard'],
        status: 'ACTIVE',
        startsAt: new Date(Date.now() - 60_000).toISOString(),
      };
      const bad = await ctx.http
        .post('/v1/admin/ads')
        .set(as(admin))
        .send({ ...base, title: 'Bad', targetUrl: 'http://insecure.example', targeting: {} })
        .expect(400);
      expect(bad.body.details.errors.join(' ')).toMatch(/https/);
      await ctx.http
        .post('/v1/admin/ads')
        .set(as(admin))
        .send({ ...base, title: 'Unknown spot', placements: ['nowhere'], targeting: {} })
        .expect(400);

      const open = await ctx.http
        .post('/v1/admin/ads')
        .set(as(admin))
        .send({
          ...base,
          title: 'Packaging for exporters',
          body: '10% off first order',
          targeting: { audience: 'everyone' },
          frequencyCap: 2,
          pricing: 'CPM',
          ratePaise: 50_000,
        })
        .expect(201);
      openAd = open.body.items.find((a: AdView) => a.title === 'Packaging for exporters');
      const vadodara = lookups.cities.find((c) => c.name === 'Vadodara')!.id;
      const local = await ctx.http
        .post('/v1/admin/ads')
        .set(as(admin))
        .send({
          ...base,
          title: 'Vadodara members only',
          targeting: { audience: 'members', cityIds: [vadodara] },
          pricing: 'CPC',
          ratePaise: 500,
          weight: 10,
        })
        .expect(201);
      localAd = local.body.items.find((a: AdView) => a.title === 'Vadodara members only');
      await ctx.http
        .post('/v1/admin/ads')
        .set(as(admin))
        .send({ ...base, title: 'Paused one', status: 'PAUSED', targeting: {} })
        .expect(201);
      await ctx.http
        .post('/v1/admin/ads')
        .set(as(admin))
        .send({
          ...base,
          title: 'Future one',
          startsAt: new Date(Date.now() + 86_400_000).toISOString(),
          targeting: {},
        })
        .expect(201);
      await ctx.http
        .patch('/v1/me/profile')
        .set(as(member))
        .send({ fullName: 'Asha Mehta', cityId: vadodara })
        .expect(200);
    });

    it('serves by targeting: guests get untargeted ads, matching members get theirs', async () => {
      const g = await serve(guest(1));
      expect(g.map((a) => a.title)).toEqual(['Packaging for exporters']);
      expect(g[0]).toMatchObject({
        advertiser: 'Mehta Exports',
        ctaLabel: 'Learn more',
        clickUrl: expect.stringMatching(/^\/v1\/public\/ads\/.+\/click\?p=dashboard&t=/),
      });
      const placements = (await ctx.http.get('/v1/admin/ad-placements').set(as(admin)).expect(200))
        .body.items;
      const dashboard = placements.find((p: { key: string }) => p.key === 'dashboard');
      await ctx.http
        .patch(`/v1/admin/ad-placements/${dashboard.id}`)
        .set(as(admin))
        .send({ maxAds: 2 })
        .expect(200);
      const m = await serve({ ...as(member), 'user-agent': PHONE });
      expect(m.map((a) => a.title).sort()).toEqual([
        'Packaging for exporters',
        'Vadodara members only',
      ]);
      // Placements without ads, or switched off, show nothing.
      expect(await serve(guest(1), 'browse')).toEqual([]);
    });

    it('caps how often one viewer sees an ad, and ignores bots', async () => {
      // guest-1 has seen the open ad once; the cap is 2 a day.
      expect((await serve(guest(1))).map((a) => a.title)).toEqual(['Packaging for exporters']);
      expect(await serve(guest(1))).toEqual([]);
      expect((await serve(guest(2))).length).toBe(1);
      await ctx.http
        .get('/v1/public/ads?placement=dashboard')
        .set('user-agent', 'Googlebot/2.1')
        .expect(200);
    });

    it('counts clicks with a valid token, then sends the visitor to the advertiser', async () => {
      const [ad] = await serve(guest(3));
      const res = await ctx.http.get(ad!.clickUrl).set(guest(3)).expect(302);
      expect(res.headers.location).toBe('https://mehta.example/offer');
      const forged = ad!.clickUrl.replace(/t=[^&]+/, 't=forged');
      await ctx.http.get(forged).set(guest(3)).expect(302);
      // More than 3 clicks by one viewer in a day count as 3.
      for (let i = 0; i < 4; i += 1) await ctx.http.get(ad!.clickUrl).set(guest(4)).expect(302);
    });

    it('writes counts and reports impressions, clicks, CTR and revenue', async () => {
      expect(await ctx.app.get(AdsServingService).flush()).toBeGreaterThan(0);
      const report = (await ctx.http.get('/v1/admin/ads/report').set(as(admin)).expect(200))
        .body as AdsReport;
      const open = report.byAd.find((a) => a.id === openAd.id)!;
      // Impressions: guest-1 ×2, member ×1, guest-2 ×1, guest-3 ×1 (bots are not counted).
      expect(open).toMatchObject({ impressions: 5, clicks: 4, pricing: 'CPM' });
      expect(open.ctr).toBeCloseTo(0.8);
      expect(open.revenuePaise).toBe(Math.round((5 * 50_000) / 1000));
      expect(report.byAd.find((a) => a.id === localAd.id)).toMatchObject({
        impressions: 1,
        clicks: 0,
        revenuePaise: 0,
      });
      expect(report.totals).toMatchObject({ impressions: 6, clicks: 4 });
      expect(report.byPlacement.find((p) => p.placement === 'dashboard')).toMatchObject({
        impressions: 6,
      });
      expect(report.daily.at(-1)).toMatchObject({ impressions: 6, clicks: 4 });
      expect(await ctx.app.get(AdsServingService).flush()).toBe(0);
      const list = (await ctx.http.get('/v1/admin/ads').set(as(admin)).expect(200)).body
        .items as AdView[];
      expect(list.find((a) => a.id === openAd.id)).toMatchObject({ impressions: 5, clicks: 4 });
    });

    it('stops serving paused ads and switched-off placements', async () => {
      await ctx.http
        .patch(`/v1/admin/ads/${openAd.id}`)
        .set(as(admin))
        .send({ status: 'PAUSED' })
        .expect(200);
      expect(await serve(guest(9))).toEqual([]);
      await ctx.http
        .patch(`/v1/admin/ads/${openAd.id}`)
        .set(as(admin))
        .send({ status: 'ACTIVE' })
        .expect(200);
      const placements = (await ctx.http.get('/v1/admin/ad-placements').set(as(admin)).expect(200))
        .body.items;
      const dashboard = placements.find((p: { key: string }) => p.key === 'dashboard');
      await ctx.http
        .patch(`/v1/admin/ad-placements/${dashboard.id}`)
        .set(as(admin))
        .send({ isActive: false })
        .expect(200);
      expect(await serve(guest(10))).toEqual([]);
    });
  });

  describe('payment-provider plugins', () => {
    let order: OrderView;
    const sign = (body: string) => createHmac('sha256', DEMOPAY_SECRET).update(body).digest('hex');
    const callback = (body: object, signature?: string) => {
      const raw = JSON.stringify(body);
      return ctx.http
        .post('/v1/public/payments/providers/demopay/callback')
        .set('content-type', 'application/json')
        .set('x-demopay-signature', signature ?? sign(raw))
        .send(raw);
    };

    it('offers the plugin provider at checkout and sends the member to its page', async () => {
      const quote = (
        await ctx.http
          .post('/v1/payments/quote')
          .set(as(member))
          .send({ planKey: 'pro-monthly' })
          .expect(200)
      ).body as QuoteView;
      expect(quote.providers.map((p) => p.key)).toEqual(['manual', 'demopay']);
      order = (
        await ctx.http
          .post('/v1/payments/orders')
          .set(as(member))
          .send({
            planKey: 'pro-monthly',
            billing: { name: 'Asha', state: '24' },
            provider: 'demopay',
          })
          .expect(201)
      ).body;
      // The order page asks the plugin what to do next: open its payment page.
      expect(order.next).toEqual({
        type: 'redirect',
        url: `https://pay.example/checkout/${order.number}`,
      });
      const admins = (await ctx.http.get('/v1/admin/payments/providers').set(as(root)).expect(200))
        .body.items;
      expect(admins.map((p: { key: string }) => p.key)).toContain('demopay');
    });

    it('confirms payments only from valid callbacks with the right amount', async () => {
      const ref = `dp_${order.number}`;
      await callback(
        { ref, id: 'dp-pay-1', amount: order.tax.totalPaise, state: 'captured' },
        'forged',
      ).expect(200);
      await callback({ ref, id: 'dp-pay-1', amount: 100, state: 'captured' }).expect(200);
      await callback({ ref, id: 'dp-pay-1', amount: order.tax.totalPaise, state: 'failed' }).expect(
        200,
      );
      expect(
        (await ctx.http.get(`/v1/payments/orders/${order.id}`).set(as(member)).expect(200)).body
          .status,
      ).toBe('PENDING');
      await callback({
        ref,
        id: 'dp-pay-1',
        amount: order.tax.totalPaise,
        state: 'captured',
      }).expect(200);
      const paid = (
        await ctx.http.get(`/v1/payments/orders/${order.id}`).set(as(member)).expect(200)
      ).body as OrderView;
      expect(paid).toMatchObject({
        status: 'PAID',
        payments: [{ provider: 'demopay', reference: 'dp-pay-1', status: 'SUCCEEDED' }],
      });
      await ctx.http.post('/v1/public/payments/providers/nope/callback').send({}).expect(404);
    });

    it('withdraws the provider when the plugin is disabled', async () => {
      await ctx.http
        .patch('/v1/admin/modules/demopay')
        .set(as(root))
        .send({ enabled: false })
        .expect(200);
      const quote = (
        await ctx.http
          .post('/v1/payments/quote')
          .set(as(member))
          .send({ planKey: 'pro-yearly' })
          .expect(200)
      ).body as QuoteView;
      expect(quote.providers.map((p) => p.key)).toEqual(['manual']);
      await callback({ ref: 'x', id: 'y', amount: 1, state: 'captured' }).expect(404);
    });
  });
});
