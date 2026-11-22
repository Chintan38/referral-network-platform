import type { BillingOverview, CouponView, OrderView, PlanView, QuoteView } from '@rnp/shared';
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RolesService } from '../../src/core/users/roles.service.js';
import { CardPlanService } from '../../src/modules/cards/card-plan.service.js';
import { MasterDataService } from '../../src/modules/masterdata/masterdata.service.js';
import { PlansService } from '../../src/modules/payments/plans.service.js';
import { RazorpayProvider } from '../../src/modules/payments/providers/builtin.providers.js';
import { SubscriptionsService } from '../../src/modules/payments/subscriptions.service.js';
import { createTestApp, waitFor, type SignedIn, type TestContext } from '../helpers/test-app.js';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(32, 1),
]);
const KEY_SECRET = 'rzp_test_secret_value';
const WEBHOOK_SECRET = 'rzp_webhook_secret_value';
const GUJARAT = { name: 'Asha Mehta', state: '24' };

describe('Phase 8 part 1: plans, checkout, coupons, manual and online payments, invoices', () => {
  let ctx: TestContext;
  let root: SignedIn;
  let admin: SignedIn;
  let member: SignedIn;
  let other: SignedIn;
  const as = (user: SignedIn) => ({ authorization: `Bearer ${user.accessToken}` });

  const billing = (user: SignedIn) =>
    ctx.http
      .get('/v1/billing/me')
      .set(as(user))
      .expect(200)
      .then((r) => r.body as BillingOverview);

  const checkout = (user: SignedIn, body: Record<string, unknown>, status = 201) =>
    ctx.http
      .post('/v1/payments/orders')
      .set(as(user))
      .send({ itemType: 'PLAN', billing: GUJARAT, ...body })
      .expect(status)
      .then((r) => r.body as OrderView);

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.app.get(MasterDataService).seedReferenceData();
    await ctx.app.get(PlansService).seedDefaults();
    root = await ctx.signInAsSuperAdmin('root@example.com');
    admin = await ctx.signIn('admin@example.com');
    await ctx.app.get(RolesService).grant(admin.userId, 'ADMIN', null);
    member = await ctx.signIn('member@example.com');
    other = await ctx.signIn('other@example.com');
    await ctx.http
      .patch('/v1/me/profile')
      .set(as(member))
      .send({ fullName: 'Asha Mehta' })
      .expect(200);
  });

  afterAll(async () => {
    await ctx.close();
  });

  describe('plans and prices', () => {
    it('seeds Free and Pro monthly and yearly, prices before GST', async () => {
      const plans = (await ctx.http.get('/v1/public/plans').expect(200)).body.items as PlanView[];
      expect(plans.map((p) => [p.key, p.pricePaise, p.interval])).toEqual([
        ['free', 0, 'NONE'],
        ['pro-monthly', 49_900, 'MONTH'],
        ['pro-yearly', 499_900, 'YEAR'],
      ]);
      expect(await ctx.app.get(PlansService).seedDefaults()).toBe(0);
      const start = await billing(member);
      expect(start.current).toMatchObject({ source: 'FREE', plan: { key: 'free' } });
      expect(start.trialAvailable).toEqual(['pro']);
    });

    it('adds GST: CGST and SGST in the seller state, IGST elsewhere', async () => {
      const quote = async (state: string) =>
        (
          await ctx.http
            .post('/v1/payments/quote')
            .set(as(member))
            .send({ planKey: 'pro-monthly', state })
            .expect(200)
        ).body as QuoteView;
      const gujarat = await quote('24');
      expect(gujarat.tax).toMatchObject({
        subtotalPaise: 49_900,
        taxablePaise: 49_900,
        cgstPaise: 4_491,
        sgstPaise: 4_491,
        igstPaise: 0,
        totalPaise: 58_882,
        intraState: true,
      });
      const maharashtra = await quote('27');
      expect(maharashtra.tax).toMatchObject({
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 8_982,
        totalPaise: 58_882,
        intraState: false,
      });
      // Razorpay is off until switched on and set up.
      expect(gujarat.providers.map((p) => p.key)).toEqual(['manual']);
      await ctx.http
        .post('/v1/payments/quote')
        .set(as(member))
        .send({ planKey: 'free' })
        .expect(400);
    });

    it('lets super admins edit plans, never admins', async () => {
      await ctx.http.get('/v1/admin/plans').set(as(admin)).expect(403);
      const plans = (await ctx.http.get('/v1/admin/plans').set(as(root)).expect(200)).body
        .items as PlanView[];
      const yearly = plans.find((p) => p.key === 'pro-yearly')!;
      const bad = await ctx.http
        .patch(`/v1/admin/plans/${yearly.id}`)
        .set(as(root))
        .send({ pricePaise: 0 })
        .expect(400);
      expect(bad.body.details.errors.join(' ')).toMatch(/needs a price/);
      const edited = await ctx.http
        .patch(`/v1/admin/plans/${yearly.id}`)
        .set(as(root))
        .send({ description: 'Best value' })
        .expect(200);
      expect(edited.body).toMatchObject({ key: 'pro-yearly', description: 'Best value' });
      await ctx.http
        .post('/v1/admin/plans')
        .set(as(root))
        .send({
          key: 'team',
          name: 'Team',
          tier: 'team',
          interval: 'MONTH',
          pricePaise: 149_900,
          features: ['cards.pro'],
          limits: { asksPerMonth: null, myThemes: 20, boostCredits: 10 },
          trialDays: 0,
          isPublic: false,
          isActive: true,
          sortOrder: 20,
        })
        .expect(201);
    });
  });

  describe('manual payments with admin approval', () => {
    let order: OrderView;

    it('creates an order with payment instructions', async () => {
      await ctx.settings.update(
        { 'payments.manual_upi_id': 'rnp@okhdfc', 'payments.manual_upi_name': 'RNP' },
        null,
      );
      const bad = await checkout(
        member,
        {
          planKey: 'pro-monthly',
          provider: 'manual',
          billing: { ...GUJARAT, gstin: '27AAPFU0939F1ZV' },
        },
        400,
      );
      expect(JSON.stringify(bad)).toMatch(/another state/);
      order = await checkout(member, {
        planKey: 'pro-monthly',
        provider: 'manual',
        billing: { ...GUJARAT, gstin: '24AAPFU0939F1ZV', address: 'Alkapuri, Vadodara' },
      });
      expect(order).toMatchObject({
        status: 'PENDING',
        provider: 'manual',
        number: expect.stringMatching(/^ORD-\d{4}-000001$/),
        tax: { totalPaise: 58_882 },
      });
      expect(order.next).toMatchObject({ type: 'manual', upi: { id: 'rnp@okhdfc' } });
      if (order.next.type === 'manual') expect(order.next.upi!.url).toContain('am=588.82');
    });

    it('takes a reference and screenshot, then waits for an admin', async () => {
      const shot = await ctx.http
        .post('/v1/payments/uploads')
        .set(as(member))
        .attach('file', PNG, 'paid.png')
        .expect(201);
      const sent = await ctx.http
        .post(`/v1/payments/orders/${order.id}/manual`)
        .set(as(member))
        .send({ method: 'UPI', reference: 'UTR123456789', screenshotFileId: shot.body.fileId })
        .expect(200);
      expect(sent.body).toMatchObject({
        status: 'AWAITING_APPROVAL',
        payments: [{ status: 'PENDING', reference: 'UTR123456789', method: 'UPI' }],
      });
      await ctx.http
        .post(`/v1/payments/orders/${order.id}/manual`)
        .set(as(member))
        .send({ method: 'UPI', reference: 'UTR-again' })
        .expect(409);
      await waitFor(
        () =>
          ctx.mail.to('member@example.com').some((m) => /received your payment/.test(m.subject)),
        'receipt email',
      );

      await ctx.http
        .get('/v1/admin/payments/orders?status=AWAITING_APPROVAL')
        .set(as(member))
        .expect(403);
      const queue = await ctx.http
        .get('/v1/admin/payments/orders?status=AWAITING_APPROVAL')
        .set(as(admin))
        .expect(200);
      expect(queue.body.items).toHaveLength(1);
      expect(queue.body.items[0]).toMatchObject({
        number: order.number,
        member: { name: 'Asha Mehta' },
      });
      expect(queue.body.items[0].payments[0].screenshotUrl).toMatch(/^\/v1\/files\//);
    });

    it('lets an admin reject with a reason; the member sends it again', async () => {
      const paymentId = (
        await ctx.http.get(`/v1/admin/payments/orders/${order.id}`).set(as(admin)).expect(200)
      ).body.payments[0].id;
      const rejected = await ctx.http
        .post(`/v1/admin/payments/payments/${paymentId}/reject`)
        .set(as(admin))
        .send({ reason: 'No payment with this UTR' })
        .expect(200);
      expect(rejected.body).toMatchObject({
        status: 'PENDING',
        payments: [{ status: 'REJECTED', rejectionReason: 'No payment with this UTR' }],
      });
      await waitFor(
        () => ctx.mail.to('member@example.com').some((m) => /could not confirm/.test(m.subject)),
        'rejection email',
      );
      await ctx.http
        .post(`/v1/admin/payments/payments/${paymentId}/approve`)
        .set(as(admin))
        .expect(409);
      await ctx.http
        .post(`/v1/payments/orders/${order.id}/manual`)
        .set(as(member))
        .send({ method: 'BANK_TRANSFER', reference: 'NEFT998877' })
        .expect(200);
    });

    it('approval activates the plan and issues a GST invoice', async () => {
      const detail = (
        await ctx.http.get(`/v1/admin/payments/orders/${order.id}`).set(as(admin)).expect(200)
      ).body;
      const pending = detail.payments.find((p: { status: string }) => p.status === 'PENDING');
      const approved = await ctx.http
        .post(`/v1/admin/payments/payments/${pending.id}/approve`)
        .set(as(admin))
        .expect(200);
      expect(approved.body).toMatchObject({
        status: 'PAID',
        invoiceNumber: expect.stringMatching(/^INV\/\d{4}-\d{2}\/00001$/),
      });
      // Approving twice does nothing more.
      await ctx.http
        .post(`/v1/admin/payments/payments/${pending.id}/approve`)
        .set(as(admin))
        .expect(409);

      const now = await billing(member);
      expect(now.current).toMatchObject({
        status: 'ACTIVE',
        source: 'PURCHASE',
        plan: { key: 'pro-monthly' },
      });
      expect(await ctx.app.get(CardPlanService).isPro(member.userId)).toBe(true);
      expect(await ctx.app.get(SubscriptionsService).has(other.userId, 'cards.pro')).toBe(false);
      await waitFor(
        () => ctx.mail.to('member@example.com').some((m) => /Payment confirmed/.test(m.subject)),
        'paid email',
      );

      const invoices = (await ctx.http.get('/v1/billing/me/invoices').set(as(member)).expect(200))
        .body.items;
      expect(invoices).toHaveLength(1);
      const pdf = await ctx.http
        .get(`/v1/billing/me/invoices/${invoices[0].id}/pdf`)
        .set(as(member))
        .buffer(true)
        .expect(200);
      expect(pdf.headers['content-type']).toBe('application/pdf');
      expect(Buffer.from(pdf.body).subarray(0, 5).toString()).toBe('%PDF-');
      await ctx.http
        .get(`/v1/billing/me/invoices/${invoices[0].id}/pdf`)
        .set(as(other))
        .expect(404);
      await ctx.http
        .get(`/v1/admin/payments/invoices/${invoices[0].id}/pdf`)
        .set(as(admin))
        .expect(200);
    });

    it('a second month extends the plan from the end of the current one', async () => {
      const before = (await billing(member)).current!.currentPeriodEnd!;
      const again = await checkout(member, { planKey: 'pro-monthly', provider: 'manual' });
      await ctx.http
        .post(`/v1/payments/orders/${again.id}/manual`)
        .set(as(member))
        .send({ method: 'CASH', reference: 'Receipt 42' })
        .expect(200);
      const paymentId = (
        await ctx.http.get(`/v1/admin/payments/orders/${again.id}`).set(as(admin)).expect(200)
      ).body.payments[0].id;
      await ctx.http
        .post(`/v1/admin/payments/payments/${paymentId}/approve`)
        .set(as(admin))
        .expect(200);
      const after = (await billing(member)).current!.currentPeriodEnd!;
      const days = (Date.parse(after) - Date.parse(before)) / 86_400_000;
      expect(days).toBeGreaterThanOrEqual(28);
      expect(days).toBeLessThanOrEqual(31);
    });
  });

  describe('coupons', () => {
    let coupon: CouponView;

    it('lets super admins create coupons with limits', async () => {
      await ctx.http.post('/v1/admin/coupons').set(as(admin)).send({}).expect(403);
      const invalid = await ctx.http
        .post('/v1/admin/coupons')
        .set(as(root))
        .send({
          code: 'big',
          type: 'PERCENT',
          value: 150,
          maxRedemptions: null,
          perUserLimit: 1,
          validFrom: null,
          expiresAt: null,
          planKeys: [],
          appliesTo: ['PLAN'],
          minAmountPaise: 0,
          isActive: true,
        })
        .expect(400);
      expect(invalid.body.details.errors.join(' ')).toMatch(/at most 100/);
      coupon = (
        await ctx.http
          .post('/v1/admin/coupons')
          .set(as(root))
          .send({
            code: 'launch100',
            description: 'Launch offer',
            type: 'PERCENT',
            value: 100,
            maxRedemptions: 2,
            perUserLimit: 1,
            validFrom: null,
            expiresAt: null,
            planKeys: ['pro-monthly'],
            appliesTo: ['PLAN'],
            minAmountPaise: 0,
            isActive: true,
          })
          .expect(201)
      ).body;
      expect(coupon.code).toBe('LAUNCH100');
      await ctx.http
        .post('/v1/admin/coupons')
        .set(as(root))
        .send({
          code: 'HALF',
          type: 'PERCENT',
          value: 50,
          maxRedemptions: null,
          perUserLimit: 5,
          validFrom: null,
          expiresAt: '2020-01-01T00:00:00.000Z',
          planKeys: [],
          appliesTo: ['PLAN'],
          minAmountPaise: 0,
          isActive: true,
        })
        .expect(201);
      await ctx.http
        .post('/v1/admin/coupons')
        .set(as(root))
        .send({
          code: 'FLAT100',
          type: 'FLAT',
          value: 10_000,
          maxRedemptions: null,
          perUserLimit: 5,
          validFrom: null,
          expiresAt: null,
          planKeys: [],
          appliesTo: ['PLAN'],
          minAmountPaise: 0,
          isActive: true,
        })
        .expect(201);
    });

    it('applies flat discounts before GST and explains bad codes', async () => {
      const q = async (couponCode: string, planKey = 'pro-monthly') =>
        (
          await ctx.http
            .post('/v1/payments/quote')
            .set(as(other))
            .send({ planKey, couponCode, state: '27' })
            .expect(200)
        ).body as QuoteView;
      const flat = await q('flat100');
      expect(flat.tax).toMatchObject({
        discountPaise: 10_000,
        taxablePaise: 39_900,
        igstPaise: 7_182,
        totalPaise: 47_082,
      });
      expect((await q('HALF')).coupon).toMatchObject({
        ok: false,
        message: 'This coupon has expired',
      });
      expect((await q('NOPE')).coupon).toMatchObject({
        ok: false,
        message: 'This coupon code is not valid',
      });
      expect((await q('LAUNCH100', 'pro-yearly')).coupon).toMatchObject({
        ok: false,
        message: 'This coupon is for another plan',
      });
      await checkout(
        other,
        { planKey: 'pro-monthly', provider: 'manual', couponCode: 'NOPE' },
        400,
      );
    });

    it('makes the order free with a 100% coupon, once per member', async () => {
      const q = (
        await ctx.http
          .post('/v1/payments/quote')
          .set(as(other))
          .send({ planKey: 'pro-monthly', couponCode: 'LAUNCH100', state: '24' })
          .expect(200)
      ).body as QuoteView;
      expect(q.tax.totalPaise).toBe(0);
      expect(q.providers.map((p) => p.key)).toEqual(['free']);
      const order = await checkout(other, {
        planKey: 'pro-monthly',
        provider: 'free',
        couponCode: 'LAUNCH100',
      });
      expect(order).toMatchObject({
        status: 'PAID',
        couponCode: 'LAUNCH100',
        invoiceNumber: null,
        tax: { totalPaise: 0 },
      });
      expect((await billing(other)).current).toMatchObject({
        plan: { key: 'pro-monthly' },
        status: 'ACTIVE',
      });
      const again = (
        await ctx.http
          .post('/v1/payments/quote')
          .set(as(other))
          .send({ planKey: 'pro-monthly', couponCode: 'LAUNCH100' })
          .expect(200)
      ).body as QuoteView;
      expect(again.coupon).toMatchObject({
        ok: false,
        message: 'You have already used this coupon',
      });
      // A paid plan cannot be bought through the free provider.
      await checkout(other, { planKey: 'pro-monthly', provider: 'free' }, 400);

      const report = await ctx.http
        .get(`/v1/admin/coupons/${coupon.id}/redemptions`)
        .set(as(root))
        .expect(200);
      expect(report.body.items).toEqual([
        expect.objectContaining({ userId: other.userId, discountPaise: 49_900 }),
      ]);
      const list = (await ctx.http.get('/v1/admin/coupons').set(as(root)).expect(200)).body
        .items as CouponView[];
      expect(list.find((c) => c.code === 'LAUNCH100')).toMatchObject({
        redemptions: 1,
        discountGivenPaise: 49_900,
      });
    });

    it('stops coupons when switched off', async () => {
      await ctx.settings.update({ 'payments.coupons_enabled': false }, null);
      const q = (
        await ctx.http
          .post('/v1/payments/quote')
          .set(as(member))
          .send({ planKey: 'pro-monthly', couponCode: 'FLAT100' })
          .expect(200)
      ).body as QuoteView;
      expect(q.coupon).toMatchObject({ ok: false, message: 'Coupons are not accepted right now' });
      await ctx.settings.update({ 'payments.coupons_enabled': true }, null);
    });
  });

  describe('Razorpay', () => {
    let online: SignedIn;
    let order: OrderView;

    beforeAll(async () => {
      online = await ctx.signIn('online@example.com');
      const razorpay = ctx.app.get(RazorpayProvider);
      let n = 0;
      razorpay.fetchImpl = async (url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}'));
        if (String(url).endsWith('/orders')) {
          n += 1;
          return new Response(
            JSON.stringify({
              id: `order_TEST${n}`,
              amount: body.amount,
              currency: 'INR',
              receipt: body.receipt,
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ id: 'rfnd_1' }), { status: 200 });
      };
    });

    it('is offered only when switched on and both keys are set', async () => {
      await ctx.settings.update(
        { 'payments.razorpay_enabled': true, 'payments.razorpay_key_id': 'rzp_test_key' },
        null,
      );
      let q = (
        await ctx.http
          .post('/v1/payments/quote')
          .set(as(online))
          .send({ planKey: 'pro-yearly' })
          .expect(200)
      ).body as QuoteView;
      expect(q.providers.map((p) => p.key)).toEqual(['manual']);
      await ctx.settings.update(
        {
          'payments.razorpay_key_secret': KEY_SECRET,
          'payments.razorpay_webhook_secret': WEBHOOK_SECRET,
        },
        null,
      );
      q = (
        await ctx.http
          .post('/v1/payments/quote')
          .set(as(online))
          .send({ planKey: 'pro-yearly' })
          .expect(200)
      ).body as QuoteView;
      expect(q.providers.map((p) => p.key)).toEqual(['manual', 'razorpay']);
    });

    it('confirms a checkout only with a valid signature', async () => {
      order = await checkout(online, { planKey: 'pro-yearly', provider: 'razorpay' });
      expect(order.next).toMatchObject({
        type: 'razorpay',
        keyId: 'rzp_test_key',
        orderId: 'order_TEST1',
        amountPaise: 589_882,
      });
      await ctx.http
        .post(`/v1/payments/orders/${order.id}/razorpay/verify`)
        .set(as(online))
        .send({
          razorpayOrderId: 'order_TEST1',
          razorpayPaymentId: 'pay_1',
          razorpaySignature: 'forged',
        })
        .expect(400);
      const signature = createHmac('sha256', KEY_SECRET).update('order_TEST1|pay_1').digest('hex');
      await ctx.http
        .post(`/v1/payments/orders/${order.id}/razorpay/verify`)
        .set(as(other))
        .send({
          razorpayOrderId: 'order_TEST1',
          razorpayPaymentId: 'pay_1',
          razorpaySignature: signature,
        })
        .expect(404);
      const paid = await ctx.http
        .post(`/v1/payments/orders/${order.id}/razorpay/verify`)
        .set(as(online))
        .send({
          razorpayOrderId: 'order_TEST1',
          razorpayPaymentId: 'pay_1',
          razorpaySignature: signature,
        })
        .expect(200);
      expect(paid.body).toMatchObject({
        status: 'PAID',
        payments: [{ provider: 'razorpay', status: 'SUCCEEDED', reference: 'pay_1' }],
      });
      expect((await billing(online)).current).toMatchObject({ plan: { key: 'pro-yearly' } });
    });

    it('confirms payments from the webhook, once, and checks its signature', async () => {
      const second = await checkout(other, { planKey: 'pro-yearly', provider: 'razorpay' });
      const event = JSON.stringify({
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_2',
              order_id: (second.next as { orderId: string }).orderId,
              amount: second.tax.totalPaise,
            },
          },
        },
      });
      const sign = (body: string) =>
        createHmac('sha256', WEBHOOK_SECRET).update(body).digest('hex');
      await ctx.http
        .post('/v1/public/payments/razorpay/webhook')
        .set('content-type', 'application/json')
        .set('x-razorpay-signature', 'bad')
        .send(event)
        .expect(400);
      for (let i = 0; i < 2; i += 1) {
        await ctx.http
          .post('/v1/public/payments/razorpay/webhook')
          .set('content-type', 'application/json')
          .set('x-razorpay-signature', sign(event))
          .send(event)
          .expect(200);
      }
      const after = (
        await ctx.http.get(`/v1/payments/orders/${second.id}`).set(as(other)).expect(200)
      ).body as OrderView;
      expect(after.status).toBe('PAID');
      expect(after.payments).toHaveLength(1);
    });

    it('refunds through the provider and ends the plan', async () => {
      await ctx.http
        .post(`/v1/admin/payments/orders/${order.id}/refund`)
        .set(as(admin))
        .send({ reason: 'Asked to cancel' })
        .expect(403);
      const refunded = await ctx.http
        .post(`/v1/admin/payments/orders/${order.id}/refund`)
        .set(as(root))
        .send({ reason: 'Asked to cancel' })
        .expect(200);
      expect(refunded.body).toMatchObject({
        status: 'REFUNDED',
        payments: [{ status: 'REFUNDED' }],
      });
      expect((await billing(online)).current).toMatchObject({
        plan: { key: 'free' },
        source: 'FREE',
      });
      await waitFor(
        () => ctx.mail.to('online@example.com').some((m) => /Refund/.test(m.subject)),
        'refund email',
      );
    });
  });

  describe('trials, grants, cancellation and expiry', () => {
    it('gives one free trial per plan tier', async () => {
      const trial = await ctx.http
        .post('/v1/billing/me/trial')
        .set(as(admin))
        .send({ planKey: 'pro-monthly' })
        .expect(201);
      expect(trial.body).toMatchObject({
        status: 'TRIALING',
        source: 'TRIAL',
        plan: { key: 'pro-monthly' },
      });
      const days = (Date.parse(trial.body.currentPeriodEnd) - Date.now()) / 86_400_000;
      expect(Math.round(days)).toBe(14);
      await ctx.http
        .post('/v1/billing/me/trial')
        .set(as(admin))
        .send({ planKey: 'pro-yearly' })
        .expect(409);
      expect((await billing(admin)).trialAvailable).toEqual([]);
    });

    it('lets members stop at the end of the period and change their mind', async () => {
      const cancelled = await ctx.http.post('/v1/billing/me/cancel').set(as(member)).expect(200);
      expect(cancelled.body.cancelAtPeriodEnd).toBe(true);
      const resumed = await ctx.http.post('/v1/billing/me/resume').set(as(member)).expect(200);
      expect(resumed.body.cancelAtPeriodEnd).toBe(false);
      await ctx.http.post('/v1/billing/me/cancel').set(as(root)).expect(409);
    });

    it('lets super admins give a plan, and ends plans when their period is over', async () => {
      const someone = await ctx.signIn('granted@example.com');
      await ctx.http
        .post('/v1/admin/subscriptions/grant')
        .set(as(admin))
        .send({ userId: someone.userId, planKey: 'team', days: 30 })
        .expect(403);
      const granted = await ctx.http
        .post('/v1/admin/subscriptions/grant')
        .set(as(root))
        .send({ userId: someone.userId, planKey: 'team', days: 30, note: 'Chapter leader' })
        .expect(201);
      expect(granted.body).toMatchObject({
        source: 'ADMIN',
        plan: { key: 'team' },
        note: 'Chapter leader',
      });
      expect(await ctx.app.get(CardPlanService).isPro(someone.userId)).toBe(true);

      const ended = await ctx.app
        .get(SubscriptionsService)
        .expireDue(new Date(Date.now() + 400 * 86_400_000));
      expect(ended).toBeGreaterThanOrEqual(3);
      for (const user of [someone, member, admin]) {
        expect((await billing(user)).current).toMatchObject({
          plan: { key: 'free' },
          source: 'FREE',
        });
      }
      expect(await ctx.app.get(CardPlanService).isPro(someone.userId)).toBe(false);
    });
  });

  it('shows super admins which providers are ready', async () => {
    const res = await ctx.http.get('/v1/admin/payments/providers').set(as(root)).expect(200);
    expect(
      res.body.items.map((p: { key: string; available: boolean }) => [p.key, p.available]),
    ).toEqual([
      ['free', true],
      ['manual', true],
      ['razorpay', true],
    ]);
  });
});
