import { istDate, type MemberDashboard } from '@rnp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Redis } from 'ioredis';
import { REDIS } from '../../src/core/index.js';
import { RolesService } from '../../src/core/users/roles.service.js';
import { AnalyticsPreferencesService } from '../../src/modules/analytics/analytics-preferences.service.js';
import {
  AnalyticsRollupService,
  PLATFORM_OWNER,
} from '../../src/modules/analytics/analytics-rollup.service.js';
import { ThemesService } from '../../src/modules/cards/themes.service.js';
import { MasterDataService } from '../../src/modules/masterdata/masterdata.service.js';
import { createTestApp, waitFor, type SignedIn, type TestContext } from '../helpers/test-app.js';

const PHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)';
const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';

describe('Phase 7 A+B: event tracking, rollups and the member dashboard', () => {
  let ctx: TestContext;
  let root: SignedIn;
  let asker: SignedIn;
  let holder: SignedIn;
  let introId: string;
  const as = (user: SignedIn) => ({ authorization: `Bearer ${user.accessToken}` });
  const today = istDate();

  async function events(owner: SignedIn, type?: string): Promise<number> {
    return ctx.db.analyticsEvent.count({
      where: { ownerUserId: owner.userId, ...(type ? { eventType: type } : {}) },
    });
  }

  async function waitForEvents(owner: SignedIn, type: string, count: number): Promise<void> {
    await waitFor(async () => (await events(owner, type)) >= count, `${count} ${type} events`);
  }

  async function clearCache(): Promise<void> {
    const redis = ctx.app.get<Redis>(REDIS);
    const keys = await redis.keys('analytics:dash:*');
    if (keys.length) await redis.del(...keys);
  }

  async function dashboard(user: SignedIn, query = ''): Promise<MemberDashboard> {
    await ctx.app.get(AnalyticsRollupService).rollup();
    await clearCache();
    return (await ctx.http.get(`/v1/analytics/me/dashboard${query}`).set(as(user)).expect(200))
      .body as MemberDashboard;
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.app.get(MasterDataService).seedReferenceData();
    await ctx.app.get(ThemesService).seedLaunchThemes();
    root = await ctx.signInAsSuperAdmin('root@example.com');
    asker = await ctx.signIn('asker@example.com');
    holder = await ctx.signIn('holder@example.com');
    await ctx.app.get(RolesService).grant(root.userId, 'SUPER_ADMIN', null);
    for (const [user, fullName] of [
      [asker, 'Asha Asker'],
      [holder, 'Hari Holder'],
    ] as const) {
      await ctx.http.patch('/v1/me/profile').set(as(user)).send({ fullName }).expect(200);
    }
    await ctx.settings.update({ 'network.min_connections_to_ask': 0 }, null);
    await ctx.http
      .post('/v1/cards/me')
      .set(as(holder))
      .send({ username: 'hari-holder', templateKey: 'classic' })
      .expect(201);
    await ctx.http
      .patch('/v1/cards/me')
      .set(as(holder))
      .send({
        status: 'PUBLISHED',
        content: { displayName: 'Hari Holder', contact: { phone: '+91 98250 11111' } },
      })
      .expect(200);
  });

  afterAll(async () => {
    await ctx.close();
  });

  describe('A. event tracking', () => {
    it('records card views and taps without identifying visitors', async () => {
      const event = (type: string, source: string, headers: Record<string, string>) =>
        ctx.http
          .post('/v1/public/cards/hari-holder/events')
          .set(headers)
          .send({ type, source })
          .expect(202);
      await event('VIEW', 'qr', { 'user-agent': PHONE_UA, 'x-geo-city': 'Vadodara' });
      await event('VIEW', 'nfc', { 'user-agent': DESKTOP_UA, 'x-geo-city': 'Surat' });
      // Do Not Track: counted, but not as a returning visitor and without a city.
      await event('VIEW', 'link', { 'user-agent': PHONE_UA, dnt: '1', 'x-geo-city': 'Pune' });
      await event('CALL', 'qr', { 'user-agent': PHONE_UA });
      await event('SAVE_CONTACT', 'qr', { 'user-agent': PHONE_UA });
      // Bots are never counted.
      await ctx.http
        .post('/v1/public/cards/hari-holder/events')
        .set('user-agent', 'Googlebot/2.1')
        .send({ type: 'VIEW' })
        .expect(202);
      await ctx.http
        .post('/v1/public/cards/hari-holder/leads')
        .send({ name: 'Visitor', email: 'visitor@example.com', message: 'Hello' })
        .expect(201);

      await waitForEvents(holder, 'lead_submitted', 1);
      await waitForEvents(holder, 'save_contact', 1);
      expect(await events(holder, 'card_view')).toBe(3);
      expect(await events(holder, 'qr_scan')).toBe(1);
      expect(await events(holder, 'nfc_tap')).toBe(1);
      const dnt = await ctx.db.analyticsEvent.findFirst({
        where: { ownerUserId: holder.userId, eventType: 'card_view', source: 'link' },
      });
      expect(dnt).toMatchObject({ anonymousVisitorHash: '', city: null, device: 'mobile' });
      const raw = await ctx.db.analyticsEvent.findMany({ where: { eventType: 'card_view' } });
      expect(JSON.stringify(raw)).not.toMatch(/\d+\.\d+\.\d+\.\d+|::ffff/);
    });

    it('records the network: asks, matches, referrals, chats and business closed', async () => {
      const company = await ctx.http
        .post('/v1/admin/master/companies')
        .set(as(root))
        .send({ name: 'Analytics Textiles' })
        .expect(201);
      await ctx.http
        .post('/v1/connections')
        .set(as(holder))
        .send({ companyId: company.body.id })
        .expect(201);
      const ask = await ctx.http
        .post('/v1/asks')
        .set(as(asker))
        .send({ companyId: company.body.id, purpose: 'We would like to supply packaging.' })
        .expect(201);
      const match = await waitFor(async () => {
        const res = await ctx.http.get('/v1/matches/incoming').set(as(holder)).expect(200);
        return res.body.items.find((m: { ask: { id: string } }) => m.ask.id === ask.body.id);
      }, 'match');
      introId = (await ctx.http.post(`/v1/matches/${match.id}/accept`).set(as(holder)).expect(200))
        .body.id;
      await ctx.http
        .post(`/v1/introductions/${introId}/messages`)
        .set(as(asker))
        .send({ body: 'Hello Hari, thank you!' })
        .expect(201);
      await ctx.http
        .post(`/v1/introductions/${introId}/messages`)
        .set(as(holder))
        .send({ body: 'Happy to help.' })
        .expect(201);
      for (const [user, outcome] of [
        [asker, 'BUSINESS_CLOSED'],
        [holder, 'BUSINESS_CLOSED'],
      ] as const) {
        await ctx.http
          .post(`/v1/introductions/${introId}/outcome`)
          .set(as(user))
          .send({ outcome, ...(user === asker ? { dealValue: 250000 } : {}) })
          .expect(200);
      }
      const testimonial = await ctx.http
        .post('/v1/testimonials')
        .set(as(asker))
        .send({ introductionId: introId, rating: 5, text: 'Great introduction, thank you.' })
        .expect(201);
      await ctx.http
        .post(`/v1/testimonials/${testimonial.body.id}/approve`)
        .set(as(holder))
        .expect(200);

      await waitForEvents(holder, 'testimonial_received', 1);
      await waitForEvents(asker, 'business_closed', 1);
      await waitForEvents(holder, 'points_earned', 3);
      for (const [owner, type] of [
        [holder, 'connection_added'],
        [asker, 'ask_posted'],
        [asker, 'ask_matched'],
        [holder, 'match_received'],
        [holder, 'intro_requested'],
        [holder, 'intro_accepted'],
        [holder, 'referral_given'],
        [asker, 'referral_received'],
        [holder, 'message_sent'],
        [holder, 'message_received'],
        [holder, 'intro_completed'],
        [holder, 'business_closed'],
      ] as const) {
        expect(await events(owner, type), `${type}`).toBe(1);
      }
      const reply = await ctx.db.analyticsEvent.findFirstOrThrow({
        where: { ownerUserId: holder.userId, eventType: 'message_sent' },
      });
      expect((reply.meta as { responseSeconds: number }).responseSeconds).toBeGreaterThanOrEqual(0);
      const closed = await ctx.db.analyticsEvent.findFirstOrThrow({
        where: { ownerUserId: holder.userId, eventType: 'business_closed' },
      });
      expect(closed.meta).toMatchObject({ value: 250000, partnerId: asker.userId });
    });

    it('stores a redelivered event once', async () => {
      const before = await ctx.db.analyticsEvent.count();
      const outbox = await ctx.db.eventOutbox.findFirstOrThrow({ where: { name: 'lead.created' } });
      const { AnalyticsHandlers } =
        await import('../../src/modules/analytics/analytics.handlers.js');
      await ctx.app.get(AnalyticsHandlers).onLead({
        id: outbox.id,
        name: 'lead.created',
        payload: outbox.payload,
        occurredAt: outbox.createdAt.toISOString(),
      } as never);
      expect(await ctx.db.analyticsEvent.count()).toBe(before);
    });

    it('rolls events up per day, idempotently, with platform totals', async () => {
      const rollup = ctx.app.get(AnalyticsRollupService);
      await rollup.rollup();
      const value = async (owner: string, metric: string, dimension = '') =>
        Number(
          (
            await ctx.db.dailyStat.findFirst({
              where: {
                ownerUserId: owner,
                metric,
                dimension,
                date: new Date(`${today}T00:00:00Z`),
              },
            })
          )?.value ?? 0,
        );
      expect(await value(holder.userId, 'card_view')).toBe(3);
      expect(await value(holder.userId, 'card_view', 'source:qr')).toBe(1);
      expect(await value(holder.userId, 'card_view', 'device:mobile')).toBe(2);
      expect(await value(holder.userId, 'card_view', 'city:Vadodara')).toBe(1);
      expect(await value(holder.userId, 'card_unique_visitors')).toBe(2);
      expect(await value(holder.userId, 'business_value')).toBe(250000);
      expect(await value(PLATFORM_OWNER, 'card_view')).toBe(3);

      const rows = await ctx.db.dailyStat.count();
      await rollup.rebuild(today, [holder.userId, asker.userId]);
      expect(await ctx.db.dailyStat.count()).toBe(rows);
      expect(await value(holder.userId, 'card_view')).toBe(3);
    });
  });

  describe('B. member dashboard', () => {
    it('shows KPIs, card performance, communication, referrals, points and network', async () => {
      const d = await dashboard(holder, '?compare=true');
      expect(d.range).toMatchObject({ to: today, days: 30 });
      const kpi = (key: string) => d.kpis.find((k) => k.key === key)!;
      expect(kpi('cardViews')).toMatchObject({ value: 3, previous: 0, change: null });
      expect(kpi('contactActions').value).toBe(2);
      expect(kpi('inquiries').value).toBe(1);
      expect(kpi('referrals').value).toBe(1);
      expect(kpi('points').value).toBeGreaterThan(0);

      expect(d.card.daily).toHaveLength(30);
      expect(d.card.daily.at(-1)).toMatchObject({ date: today, views: 3, uniqueVisitors: 2 });
      expect(d.card.actions).toMatchObject({ call_tap: 1, save_contact: 1, whatsapp_tap: 0 });
      expect(d.card.sources).toEqual({ qr: 1, nfc: 1, link: 1 });
      expect(d.card.devices).toEqual({ mobile: 2, desktop: 1 });
      expect(d.card.topCities).toEqual([
        { city: 'Surat', views: 1 },
        { city: 'Vadodara', views: 1 },
      ]);
      expect(d.card.funnel).toEqual({ views: 3, contactActions: 2, inquiries: 1, appointments: 0 });

      expect(d.communication).toMatchObject({ calls: 1, messagesSent: 1, messagesReceived: 1 });
      expect(d.communication.averageResponseSeconds).not.toBeNull();

      expect(d.referrals).toMatchObject({
        given: 1,
        received: 0,
        businessClosed: 1,
        businessValue: 250000,
        successRate: 1,
      });
      expect(d.referrals.monthly).toHaveLength(12);
      expect(d.referrals.monthly.at(-1)).toMatchObject({ month: today.slice(0, 7), given: 1 });
      expect(d.referrals.topPartners).toEqual([
        { userId: asker.userId, name: 'Asha Asker', introductions: 1 },
      ]);

      expect(d.points.earned).toBeGreaterThan(0);
      expect(Object.keys(d.points.byActivity)).toEqual(
        expect.arrayContaining(['INTRO_ACCEPTED', 'BUSINESS_CLOSED']),
      );
      expect(d.network).toMatchObject({ connectionsAdded: 1, matchesReceived: 1 });
      expect(d.network.profileCompleteness.missing).toContain('Photo');
    });

    it('gives the asker their own view only', async () => {
      const d = await dashboard(asker);
      expect(d.kpis.find((k) => k.key === 'cardViews')!.value).toBe(0);
      expect(d.network).toMatchObject({ asksPosted: 1, asksMatched: 1, matchRate: 1 });
      expect(d.referrals).toMatchObject({ received: 1, given: 0 });
      expect(d.insights.suggestions.map((s) => s.href)).toContain('/card');
      // No way to ask for another member's numbers.
      await ctx.http
        .get(`/v1/analytics/me/dashboard?userId=${holder.userId}`)
        .set(as(asker))
        .expect(400);
    });

    it('validates ranges and compares with the previous period', async () => {
      await ctx.http.get('/v1/analytics/me/dashboard?from=2026-13-01').set(as(holder)).expect(400);
      await ctx.http
        .get('/v1/analytics/me/dashboard?from=2024-01-01&to=2026-01-01')
        .set(as(holder))
        .expect(400);
      const week = await dashboard(holder, `?from=${today}&to=${today}&compare=true`);
      expect(week.range.days).toBe(1);
      expect(week.card.daily).toEqual([
        { date: today, views: 3, uniqueVisitors: 2, previousViews: 0 },
      ]);
    });

    it('caches dashboards for a minute', async () => {
      await dashboard(holder);
      await ctx.http
        .post('/v1/public/cards/hari-holder/events')
        .set('user-agent', PHONE_UA)
        .send({ type: 'VIEW' })
        .expect(202);
      await waitForEvents(holder, 'card_view', 4);
      await ctx.app.get(AnalyticsRollupService).rollup();
      const cached = await ctx.http.get('/v1/analytics/me/dashboard').set(as(holder)).expect(200);
      expect(cached.body.kpis[0].value).toBe(3);
      const fresh = await dashboard(holder);
      expect(fresh.kpis[0].value).toBe(4);
    });

    it('exports daily numbers as CSV', async () => {
      const res = await ctx.http
        .get(`/v1/analytics/me/export?from=${today}&to=${today}`)
        .set(as(holder))
        .expect(200);
      expect(res.headers['content-type']).toContain('text/csv');
      const [header, row] = res.text.trim().split('\r\n');
      expect(header!.split(',').slice(0, 3)).toEqual(['date', 'card_views', 'unique_visitors']);
      expect(row!.split(',').slice(0, 2)).toEqual([today, '4']);
    });

    it('saves goals and the weekly report, and sends the report', async () => {
      await ctx.http
        .put('/v1/analytics/me/preferences')
        .set(as(holder))
        .send({ weeklyReport: true, goals: [{ metric: 'card_view', target: 50 }] })
        .expect(200);
      await ctx.http
        .put('/v1/analytics/me/preferences')
        .set(as(holder))
        .send({
          weeklyReport: true,
          goals: [
            { metric: 'card_view', target: 50 },
            { metric: 'card_view', target: 60 },
          ],
        })
        .expect(400);
      const d = await dashboard(holder);
      expect(d.insights.goals).toEqual([
        { metric: 'card_view', label: 'Card views', target: 50, current: 4 },
      ]);

      const reports = ctx.app.get(AnalyticsPreferencesService);
      const sentBefore = ctx.mail.to('holder@example.com').length;
      expect(await reports.sendWeeklyReports(new Date(), true)).toBe(1);
      await waitFor(
        () => ctx.mail.to('holder@example.com').length > sentBefore,
        'weekly report email',
      );
      expect(ctx.mail.to('holder@example.com').at(-1)!.subject).toMatch(/card views/);
      // Not twice in the same week.
      expect(await reports.sendWeeklyReports(new Date(), true)).toBe(0);
      // Only on Monday mornings unless forced: a Sunday sends nothing.
      expect(await reports.sendWeeklyReports(new Date('2026-11-22T06:00:00Z'))).toBe(0);
    });

    it('erases a member’s analytics and the links other members have to them', async () => {
      await ctx.http
        .post('/v1/me/erase')
        .set(as(asker))
        .send({ confirmEmail: 'asker@example.com' })
        .expect(204);
      expect(await events(asker)).toBe(0);
      expect(await ctx.db.dailyStat.count({ where: { ownerUserId: asker.userId } })).toBe(0);
      const holderRows = await ctx.db.analyticsEvent.findMany({
        where: { ownerUserId: holder.userId, eventType: 'referral_given' },
      });
      expect(holderRows[0]!.meta).not.toHaveProperty('partnerId');
    });
  });
});
