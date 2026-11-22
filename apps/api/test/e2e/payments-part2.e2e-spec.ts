import type { BillingOverview, OrderView, PlanView, QuoteView, RevenueReport } from '@rnp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RolesService } from '../../src/core/users/roles.service.js';
import { ThemesService } from '../../src/modules/cards/themes.service.js';
import { MasterDataService } from '../../src/modules/masterdata/masterdata.service.js';
import { NetworkHandlers } from '../../src/modules/network/network.handlers.js';
import { PlansService } from '../../src/modules/payments/plans.service.js';
import { SubscriptionsService } from '../../src/modules/payments/subscriptions.service.js';
import { createTestApp, waitFor, type SignedIn, type TestContext } from '../helpers/test-app.js';

const GUJARAT = { name: 'Asha Mehta', state: '24' };
const SHIPPING = {
  name: 'Asha',
  phone: '+91 98250 12345',
  line1: '12 Alkapuri',
  city: 'Vadodara',
  state: 'Gujarat',
  pincode: '390007',
};

describe('Phase 8 part 2: plan limits, credits, boosts, reminders, card order payment, revenue', () => {
  let ctx: TestContext;
  let root: SignedIn;
  let admin: SignedIn;
  let asker: SignedIn;
  let holders: SignedIn[];
  let companyId: string;
  let askId: string;
  const as = (user: SignedIn) => ({ authorization: `Bearer ${user.accessToken}` });

  const billing = (user: SignedIn) =>
    ctx.http
      .get('/v1/billing/me')
      .set(as(user))
      .expect(200)
      .then((r) => r.body as BillingOverview);

  /** Checkout with manual payment, then an admin approves it. */
  async function buyManually(user: SignedIn, item: Record<string, unknown>): Promise<OrderView> {
    const order = (
      await ctx.http
        .post('/v1/payments/orders')
        .set(as(user))
        .send({ ...item, billing: GUJARAT, provider: 'manual' })
        .expect(201)
    ).body as OrderView;
    await ctx.http
      .post(`/v1/payments/orders/${order.id}/manual`)
      .set(as(user))
      .send({ method: 'UPI', reference: `UTR-${order.number}` })
      .expect(200);
    const detail = (
      await ctx.http.get(`/v1/admin/payments/orders/${order.id}`).set(as(admin)).expect(200)
    ).body;
    return (
      await ctx.http
        .post(`/v1/admin/payments/payments/${detail.payments[0].id}/approve`)
        .set(as(admin))
        .expect(200)
    ).body;
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.app.get(MasterDataService).seedReferenceData();
    await ctx.app.get(PlansService).seedDefaults();
    await ctx.app.get(ThemesService).seedLaunchThemes();
    root = await ctx.signInAsSuperAdmin('root@example.com');
    admin = await ctx.signIn('admin@example.com');
    await ctx.app.get(RolesService).grant(admin.userId, 'ADMIN', null);
    asker = await ctx.signIn('asker@example.com');
    holders = [];
    for (const name of ['h1', 'h2', 'h3']) holders.push(await ctx.signIn(`${name}@example.com`));
    await ctx.settings.update(
      { 'network.min_connections_to_ask': 0, 'network.max_holders_per_ask': 1 },
      null,
    );
    companyId = (
      await ctx.http
        .post('/v1/admin/master/companies')
        .set(as(root))
        .send({ name: 'Boost Ceramics' })
        .expect(201)
    ).body.id;
    for (const h of holders) {
      await ctx.http.post('/v1/connections').set(as(h)).send({ companyId }).expect(201);
    }
  });

  afterAll(async () => {
    await ctx.close();
  });

  describe('plan limits', () => {
    it('holds free members to the Asks a month of their plan', async () => {
      const plans = (await ctx.http.get('/v1/admin/plans').set(as(root)).expect(200)).body
        .items as PlanView[];
      const free = plans.find((p) => p.key === 'free')!;
      await ctx.http
        .patch(`/v1/admin/plans/${free.id}`)
        .set(as(root))
        .send({ limits: { ...free.limits, asksPerMonth: 1 } })
        .expect(200);
      const ask = await ctx.http
        .post('/v1/asks')
        .set(as(asker))
        .send({ companyId, purpose: 'We would like to supply ceramic tiles.' })
        .expect(201);
      askId = ask.body.id;
      const limited = await ctx.http
        .post('/v1/asks')
        .set(as(asker))
        .send({ companyId, purpose: 'Another ask this month, please.' })
        .expect(403);
      expect(limited.body).toMatchObject({ code: 'PLAN_LIMIT', details: { limit: 1, used: 1 } });
      // Exactly one holder is asked (the per-ask limit is 1).
      await waitFor(
        async () => (await ctx.db.askMatch.count({ where: { askId } })) === 1,
        'first match',
      );
    });
  });

  describe('credits and boosted asks', () => {
    it('needs a credit to boost', async () => {
      expect((await billing(asker)).credits).toEqual({ boost: 0 });
      const res = await ctx.http.post(`/v1/asks/${askId}/boost`).set(as(asker)).expect(402);
      expect(res.body.code).toBe('NO_CREDITS');
    });

    it('sells boost credit packs with GST', async () => {
      const b = await billing(asker);
      expect(b.boostPack).toEqual({ key: 'boost-pack', credits: 5, pricePaise: 19_900 });
      const quote = (
        await ctx.http
          .post('/v1/payments/quote')
          .set(as(asker))
          .send({ itemType: 'CREDITS', itemKey: 'boost-pack', state: '27' })
          .expect(200)
      ).body as QuoteView;
      expect(quote.item).toMatchObject({ type: 'CREDITS', name: '5 boost credits' });
      expect(quote.tax).toMatchObject({
        subtotalPaise: 19_900,
        igstPaise: 3_582,
        totalPaise: 23_482,
      });
      const paid = await buyManually(asker, { itemType: 'CREDITS', itemKey: 'boost-pack' });
      expect(paid).toMatchObject({
        status: 'PAID',
        description: '5 boost credits',
        invoiceNumber: expect.any(String),
      });
      expect((await billing(asker)).credits).toEqual({ boost: 5 });
    });

    it('boosts: more members are asked, it is listed first, a double click spends once', async () => {
      const [first, second] = await Promise.all([
        ctx.http.post(`/v1/asks/${askId}/boost`).set(as(asker)),
        ctx.http.post(`/v1/asks/${askId}/boost`).set(as(asker)),
      ]);
      expect([first.status, second.status]).toEqual([200, 200]);
      expect((await billing(asker)).credits).toEqual({ boost: 4 });
      const days = (Date.parse(first.body.boostedUntil) - Date.now()) / 86_400_000;
      expect(Math.round(days)).toBe(7);
      // Reach doubles: a second holder gets the request.
      await waitFor(
        async () => (await ctx.db.askMatch.count({ where: { askId } })) === 2,
        'boosted reach',
      );

      // Boosting again extends it and spends another credit.
      const again = await ctx.http.post(`/v1/asks/${askId}/boost`).set(as(asker)).expect(200);
      expect(Date.parse(again.body.boostedUntil)).toBeGreaterThan(
        Date.parse(first.body.boostedUntil),
      );
      expect((await billing(asker)).credits).toEqual({ boost: 3 });

      const other = await ctx.signIn('other-asker@example.com');
      await ctx.http
        .post('/v1/asks')
        .set(as(other))
        .send({ companyId, purpose: 'A newer ask that is not boosted.', visibility: 'PUBLIC' })
        .expect(201);
      await ctx.db.ask.update({ where: { id: askId }, data: { visibility: 'PUBLIC' } });
      const search = await ctx.http.get('/v1/public/asks').expect(200);
      expect(search.body.items[0]).toMatchObject({ id: askId, boosted: true });
      expect(search.body.items[1].boosted).toBe(false);

      const matched = await ctx.db.askMatch.findFirstOrThrow({ where: { askId } });
      const holder = holders.find((h) => h.userId === matched.holderId)!;
      const incoming = await ctx.http.get('/v1/matches/incoming').set(as(holder)).expect(200);
      expect(
        incoming.body.items.find((m: { ask: { id: string } }) => m.ask.id === askId).ask.boosted,
      ).toBe(true);
      await ctx.http.post(`/v1/asks/${askId}/boost`).set(as(other)).expect(404);
    });

    it('ends boosts with the expiry job', async () => {
      await ctx.db.ask.update({
        where: { id: askId },
        data: { boostedUntil: new Date(Date.now() - 1000) },
      });
      await ctx.app.get(NetworkHandlers).expire();
      expect(
        (await ctx.db.ask.findUniqueOrThrow({ where: { id: askId } })).boostedUntil,
      ).toBeNull();
      // A new boost after the old one ended costs a credit again.
      const before = (await billing(asker)).credits.boost;
      await ctx.http.post(`/v1/asks/${askId}/boost`).set(as(asker)).expect(200);
      expect((await billing(asker)).credits.boost).toBe(before - 1);
    });

    it('gives plan credits each period and on trials, and takes back refunded packs', async () => {
      const trialist = await ctx.signIn('trialist@example.com');
      await ctx.http
        .post('/v1/billing/me/trial')
        .set(as(trialist))
        .send({ planKey: 'pro-monthly' })
        .expect(201);
      expect((await billing(trialist)).credits.boost).toBe(3);

      const buyer = await ctx.signIn('buyer@example.com');
      await buyManually(buyer, { planKey: 'pro-monthly' });
      await buyManually(buyer, { planKey: 'pro-monthly' });
      expect((await billing(buyer)).credits.boost).toBe(6);
      // Pro has no monthly ask limit.
      for (let i = 0; i < 2; i += 1) {
        await ctx.http
          .post('/v1/asks')
          .set(as(buyer))
          .send({ companyId, purpose: `Pro member ask number ${i + 1}.` })
          .expect(201);
      }

      const pack = await buyManually(buyer, { itemType: 'CREDITS', itemKey: 'boost-pack' });
      expect((await billing(buyer)).credits.boost).toBe(11);
      await ctx.http
        .post(`/v1/admin/payments/orders/${pack.id}/refund`)
        .set(as(root))
        .send({ reason: 'Bought by mistake' })
        .expect(200);
      expect((await billing(buyer)).credits.boost).toBe(6);
    });
  });

  describe('renewal reminders', () => {
    it('reminds before a paid plan or a trial ends, once', async () => {
      const subs = ctx.app.get(SubscriptionsService);
      const buyer = await ctx.db.user.findFirstOrThrow({ where: { email: 'buyer@example.com' } });
      const trialist = await ctx.db.user.findFirstOrThrow({
        where: { email: 'trialist@example.com' },
      });
      await ctx.db.subscription.updateMany({
        where: { userId: buyer.id, status: 'ACTIVE' },
        data: { currentPeriodEnd: new Date(Date.now() + 5 * 86_400_000) },
      });
      await ctx.db.subscription.updateMany({
        where: { userId: trialist.id, status: 'TRIALING' },
        data: { currentPeriodEnd: new Date(Date.now() + 2 * 86_400_000) },
      });
      expect(await subs.remindDue()).toBe(2);
      expect(await subs.remindDue()).toBe(0);
      await waitFor(
        () =>
          ctx.mail
            .to('buyer@example.com')
            .some((m) => /Your plan \(Pro \(monthly\)\) ends on/.test(m.subject)),
        'plan reminder',
      );
      await waitFor(
        () => ctx.mail.to('trialist@example.com').some((m) => /Your free trial/.test(m.subject)),
        'trial reminder',
      );
      const reminder = ctx.mail.to('buyer@example.com').find((m) => /ends on/.test(m.subject))!;
      expect(reminder.text).toContain('/checkout?plan=pro-monthly');
      // One day before: a second reminder.
      await ctx.db.subscription.updateMany({
        where: { userId: buyer.id, status: 'ACTIVE' },
        data: { currentPeriodEnd: new Date(Date.now() + 20 * 3_600_000) },
      });
      expect(await subs.remindDue()).toBe(1);
    });
  });

  describe('paying for physical card orders', () => {
    it('sells a card order through checkout with GST and marks it paid', async () => {
      await ctx.http
        .post('/v1/cards/me')
        .set(as(asker))
        .send({ username: 'asha-boost' })
        .expect(201);
      const cardOrder = await ctx.http
        .post('/v1/cards/orders')
        .set(as(asker))
        .send({
          kind: 'METAL',
          quantity: 1,
          design: { source: 'card-theme', nameOnCard: 'Asha' },
          shipping: SHIPPING,
        })
        .expect(201);
      const other = await ctx.signIn('stranger@example.com');
      await ctx.http
        .post('/v1/payments/quote')
        .set(as(other))
        .send({ itemType: 'CARD_ORDER', itemKey: cardOrder.body.id })
        .expect(409);
      const quote = (
        await ctx.http
          .post('/v1/payments/quote')
          .set(as(asker))
          .send({ itemType: 'CARD_ORDER', itemKey: cardOrder.body.id, state: '24' })
          .expect(200)
      ).body as QuoteView;
      expect(quote.item.name).toBe('1 × Metal NFC card');
      expect(quote.tax).toMatchObject({
        subtotalPaise: 199_900,
        cgstPaise: 17_991,
        sgstPaise: 17_991,
        totalPaise: 235_882,
      });

      const paid = await buyManually(asker, { itemType: 'CARD_ORDER', itemKey: cardOrder.body.id });
      expect(paid.status).toBe('PAID');
      const after = await ctx.http
        .get(`/v1/cards/orders/${cardOrder.body.id}`)
        .set(as(asker))
        .expect(200);
      expect(after.body.status).toBe('PAID');
      expect(after.body.history.at(-1)).toMatchObject({
        status: 'PAID',
        note: expect.stringContaining(paid.number),
      });
      // Paid orders cannot be paid twice.
      await ctx.http
        .post('/v1/payments/quote')
        .set(as(asker))
        .send({ itemType: 'CARD_ORDER', itemKey: cardOrder.body.id })
        .expect(409);
    });
  });

  describe('revenue for super admins', () => {
    it('reports revenue, GST, refunds and subscriptions', async () => {
      await ctx.http.get('/v1/admin/payments/revenue').set(as(admin)).expect(403);
      const r = (await ctx.http.get('/v1/admin/payments/revenue').set(as(root)).expect(200))
        .body as RevenueReport;
      // Asker: pack 23,482 (IGST) + card 2,35,882; buyer: 2 × Pro 58,882 + pack 23,482 (refunded).
      expect(r.totals.orders).toBe(5);
      expect(r.totals.taxablePaise).toBe(19_900 + 199_900 + 2 * 49_900 + 19_900);
      expect(r.totals.refundedPaise).toBe(19_900);
      expect(r.totals.netPaise).toBe(r.totals.taxablePaise - 19_900);
      expect(r.totals.grossPaise - r.totals.taxablePaise).toBe(r.totals.gstPaise);
      expect(r.byItem.map((i) => [i.label, i.orders])).toEqual([
        ['Physical cards (NFC, metal, embossed)', 1],
        ['Pro (monthly)', 2],
        ['Boost credits', 2],
      ]);
      expect(r.byProvider).toEqual([expect.objectContaining({ provider: 'manual', orders: 5 })]);
      expect(r.subscriptions).toMatchObject({
        activePaid: 1,
        trialing: 1,
        mrrPaise: 49_900,
        byPlan: [{ planKey: 'pro-monthly', active: 1 }],
      });
      expect(r.monthly.at(-1)!.taxablePaise).toBe(r.totals.taxablePaise);

      await ctx.app.get(SubscriptionsService).expireDue(new Date(Date.now() + 60 * 86_400_000));
      const later = (await ctx.http.get('/v1/admin/payments/revenue').set(as(root)).expect(200))
        .body as RevenueReport;
      expect(later.subscriptions).toMatchObject({ activePaid: 0, churnedInRange: 1, mrrPaise: 0 });

      const csv = await ctx.http.get('/v1/admin/payments/revenue/export').set(as(root)).expect(200);
      expect(csv.headers['content-type']).toContain('text/csv');
      expect(csv.text).toContain('revenue_before_gst_inr');
      expect(csv.text).toContain('Boost credits');
    });
  });
});
