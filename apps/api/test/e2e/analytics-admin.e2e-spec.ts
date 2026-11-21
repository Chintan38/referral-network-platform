import {
  istDate,
  addDays,
  type AdminAnalyticsOverview,
  type AdminGroupReport,
  type BusinessGroupView,
  type MasterLookups,
} from '@rnp/shared';
import type { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REDIS } from '../../src/core/index.js';
import { RolesService } from '../../src/core/users/roles.service.js';
import { AnalyticsRollupService } from '../../src/modules/analytics/analytics-rollup.service.js';
import { ThemesService } from '../../src/modules/cards/themes.service.js';
import { MasterDataService } from '../../src/modules/masterdata/masterdata.service.js';
import { createTestApp, waitFor, type SignedIn, type TestContext } from '../helpers/test-app.js';

const PHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)';

describe('Phase 7 C+D: admin dashboards, group reports, privacy and speed', () => {
  let ctx: TestContext;
  let root: SignedIn;
  let admin: SignedIn;
  let asker: SignedIn;
  let holder: SignedIn;
  let lookups: MasterLookups;
  let bni: BusinessGroupView;
  const today = istDate();
  const as = (user: SignedIn) => ({ authorization: `Bearer ${user.accessToken}` });

  async function fresh(): Promise<void> {
    await ctx.app.get(AnalyticsRollupService).rollup();
    const redis = ctx.app.get<Redis>(REDIS);
    const keys = await redis.keys('analytics:*dash*');
    const admin = await redis.keys('analytics:admin:*');
    if (keys.length + admin.length) await redis.del(...keys, ...admin);
  }

  async function count(user: SignedIn, type: string): Promise<number> {
    return ctx.db.analyticsEvent.count({ where: { ownerUserId: user.userId, eventType: type } });
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.app.get(MasterDataService).seedReferenceData();
    await ctx.app.get(ThemesService).seedLaunchThemes();
    root = await ctx.signInAsSuperAdmin('root@example.com');
    admin = await ctx.signIn('admin@example.com');
    await ctx.app.get(RolesService).grant(admin.userId, 'ADMIN', null);
    asker = await ctx.signIn('asker@example.com');
    holder = await ctx.signIn('holder@example.com');
    for (const [user, fullName] of [
      [asker, 'Asha Asker'],
      [holder, 'Hari Holder'],
    ] as const) {
      await ctx.http.patch('/v1/me/profile').set(as(user)).send({ fullName }).expect(200);
    }
    await ctx.settings.update({ 'network.min_connections_to_ask': 0 }, null);
    lookups = (await ctx.http.get('/v1/master/lookups').expect(200)).body;
    bni = (await ctx.http.get('/v1/master/groups').expect(200)).body.items.find(
      (g: BusinessGroupView) => g.name === 'BNI',
    );
  });

  afterAll(async () => {
    await ctx.close();
  });

  describe('C. admin and super admin dashboards', () => {
    it('counts each member as active once a day, from sign-in or session refresh', async () => {
      await waitFor(async () => (await count(holder, 'user_active')) === 1, 'active event');
      await ctx.http.post('/v1/auth/refresh').set('cookie', holder.cookie).expect(200);
      // Give the outbox a moment: a second event would show up here.
      await new Promise((r) => setTimeout(r, 300));
      expect(await count(holder, 'user_active')).toBe(1);
    });

    it('builds platform totals that count each introduction and deal once', async () => {
      const company = await ctx.http
        .post('/v1/admin/master/companies')
        .set(as(root))
        .send({ name: 'Platform Paper Mills' })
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
      const intro = await ctx.http
        .post(`/v1/matches/${match.id}/accept`)
        .set(as(holder))
        .expect(200);
      for (const user of [asker, holder]) {
        await ctx.http
          .post(`/v1/introductions/${intro.body.id}/outcome`)
          .set(as(user))
          .send({ outcome: 'BUSINESS_CLOSED', ...(user === asker ? { dealValue: 150000 } : {}) })
          .expect(200);
      }
      await waitFor(async () => (await count(holder, 'business_closed')) === 1, 'deal events');
      await fresh();

      const o = (await ctx.http.get('/v1/admin/analytics/overview').set(as(admin)).expect(200))
        .body as AdminAnalyticsOverview;
      expect(o.range).toMatchObject({ to: today, days: 30 });
      expect(o.users.registered).toBe(4);
      expect(o.users.activeLastDay).toBe(4);
      expect(o.users.monthlyActive).toBe(4);
      expect(o.network).toMatchObject({
        asks: 1,
        asksMatched: 1,
        matchRate: 1,
        introductions: 1,
        introsCompleted: 1,
        successRate: 1,
        deals: 1,
        businessValue: 150000,
      });
      expect(o.engagement.connections).toBe(1);
      expect(o.users.daily.at(-1)).toMatchObject({ date: today, registered: 4, active: 4 });
      // Aggregates only: nothing in the response points at a member.
      const text = JSON.stringify(o);
      for (const user of [asker, holder]) {
        expect(text).not.toContain(user.userId);
        expect(text).not.toContain(user.email);
      }
    });

    it('reports per group, city and chapter for verified members', async () => {
      const vadodara = lookups.cities.find((c) => c.name === 'Vadodara')!.id;
      for (const [user, chapterName] of [
        [holder, 'Analytics Titans'],
        [asker, 'Analytics Kings'],
      ] as const) {
        const m = await ctx.http
          .post('/v1/me/memberships')
          .set(as(user))
          .send({ groupId: bni.id, chapterName, cityId: vadodara })
          .expect(201);
        await ctx.http
          .post(`/v1/admin/master/memberships/${m.body.items[0].id}/verify`)
          .set(as(root))
          .send({})
          .expect(201);
      }
      await fresh();
      const report = (
        await ctx.http
          .get('/v1/admin/analytics/groups')
          .query({ groupId: bni.id })
          .set(as(admin))
          .expect(200)
      ).body as AdminGroupReport;
      expect(report.scope).toMatchObject({ groupName: 'BNI', chapterId: null });
      expect(report.totals).toMatchObject({
        members: 2,
        activeMembers: 2,
        asks: 1,
        referralsGiven: 1,
        referralsReceived: 1,
        deals: 2,
        businessValue: 300000,
      });
      const titans = report.chapters.find((c) => c.chapterName === 'Analytics Titans')!;
      expect(titans).toMatchObject({
        members: 1,
        referralsGiven: 1,
        asks: 0,
        cityName: 'Vadodara',
      });

      const chapter = (
        await ctx.http
          .get('/v1/admin/analytics/groups')
          .query({ groupId: bni.id, cityId: vadodara, chapterId: titans.chapterId })
          .set(as(admin))
          .expect(200)
      ).body as AdminGroupReport;
      expect(chapter.scope).toMatchObject({
        cityName: 'Vadodara',
        chapterName: 'Analytics Titans',
      });
      expect(chapter.totals).toMatchObject({ members: 1, referralsGiven: 1, referralsReceived: 0 });
      expect(chapter.chapters).toEqual([]);

      await ctx.http
        .get('/v1/admin/analytics/groups')
        .query({ groupId: bni.id, chapterId: '00000000-0000-4000-8000-000000000000' })
        .set(as(admin))
        .expect(404);
    });

    it('lets super admins export reports as CSV', async () => {
      const overview = await ctx.http
        .get('/v1/admin/analytics/export')
        .query({ report: 'overview', from: addDays(today, -6), to: today })
        .set(as(root))
        .expect(200);
      expect(overview.headers['content-type']).toContain('text/csv');
      const lines = overview.text.trim().split('\r\n');
      expect(lines[0]).toBe('date,registered,active_users,asks,introductions,deals,card_views');
      expect(lines).toHaveLength(8);
      expect(lines.at(-1)!.split(',').slice(0, 6)).toEqual([today, '4', '4', '1', '1', '1']);

      const groups = await ctx.http
        .get('/v1/admin/analytics/export')
        .query({ report: 'groups', groupId: bni.id })
        .set(as(root))
        .expect(200);
      expect(groups.text).toContain('BNI');
      expect(groups.text).toContain('Analytics Titans');
      await ctx.http
        .get('/v1/admin/analytics/export')
        .query({ report: 'groups' })
        .set(as(root))
        .expect(400);
    });

    it('keeps platform analytics for admins and exports for super admins', async () => {
      for (const path of [
        '/v1/admin/analytics/overview',
        `/v1/admin/analytics/groups?groupId=${bni.id}`,
      ]) {
        await ctx.http.get(path).set(as(holder)).expect(403);
        await ctx.http.get(path).expect(401);
      }
      await ctx.http.get('/v1/admin/analytics/export?report=overview').set(as(admin)).expect(403);
      await ctx.http.get('/v1/admin/analytics/export?report=overview').set(as(holder)).expect(403);
    });

    it('shows orders by status in the card report', async () => {
      const report = await ctx.http.get('/v1/admin/cards/report').set(as(admin)).expect(200);
      expect(report.body.ordersByStatus).toEqual({});
    });
  });

  describe('D. privacy and performance', () => {
    it('lets a card owner switch visit counting off', async () => {
      await ctx.http
        .post('/v1/cards/me')
        .set(as(holder))
        .send({ username: 'hari-holder' })
        .expect(201);
      const publish = (analytics: boolean) =>
        ctx.http
          .patch('/v1/cards/me')
          .set(as(holder))
          .send({
            status: 'PUBLISHED',
            content: { displayName: 'Hari Holder', privacy: { analytics, visitorOptOut: false } },
          })
          .expect(200);
      await publish(false);
      const card = await ctx.http.get('/v1/public/cards/hari-holder').expect(200);
      expect(card.body.content.privacy).toEqual({ analytics: false, visitorOptOut: false });
      const res = await ctx.http
        .post('/v1/public/cards/hari-holder/events')
        .set('user-agent', PHONE_UA)
        .send({ type: 'VIEW' })
        .expect(202);
      expect(res.body).toEqual({ counted: false });
      expect(await ctx.db.cardView.count()).toBe(0);

      await publish(true);
      const counted = await ctx.http
        .post('/v1/public/cards/hari-holder/events')
        .set('user-agent', PHONE_UA)
        .send({ type: 'VIEW' })
        .expect(202);
      expect(counted.body).toEqual({ counted: true });
      await waitFor(async () => (await count(holder, 'card_view')) === 1, 'counted view');
    });

    it('serves dashboards from rollups in well under 500 ms', async () => {
      // A year of daily rollups for one member: 365 days × 40 metrics.
      const start = addDays(today, -364);
      const metrics = [
        'card_view',
        'card_unique_visitors',
        'call_tap',
        'whatsapp_tap',
        'sms_tap',
        'email_tap',
        'directions_tap',
        'save_contact',
        'lead_submitted',
        'appointment_booked',
        'message_sent',
        'message_received',
        'referral_given',
        'referral_received',
        'business_closed',
        'business_value',
        'points',
        'ask_posted',
        'ask_matched',
        'match_received',
        'intro_accepted',
        'intro_completed',
        'connection_added',
        'testimonial_received',
      ];
      const dims = [
        'source:qr',
        'source:link',
        'device:mobile',
        'device:desktop',
        'city:Vadodara',
        'city:Surat',
      ];
      const rows: Array<{
        ownerUserId: string;
        date: Date;
        metric: string;
        dimension: string;
        value: bigint;
      }> = [];
      for (let i = 0; i < 365; i += 1) {
        const date = new Date(`${addDays(start, i)}T00:00:00Z`);
        for (const metric of metrics)
          rows.push({ ownerUserId: asker.userId, date, metric, dimension: '', value: 5n });
        for (const dimension of dims)
          rows.push({ ownerUserId: asker.userId, date, metric: 'card_view', dimension, value: 2n });
        for (const rule of ['INTRO_ACCEPTED', 'BUSINESS_CLOSED', 'TESTIMONIAL', 'STREAK']) {
          rows.push({
            ownerUserId: asker.userId,
            date,
            metric: 'points',
            dimension: `rule:${rule}`,
            value: 1n,
          });
        }
      }
      await ctx.db.dailyStat.deleteMany({ where: { ownerUserId: asker.userId } });
      await ctx.db.dailyStat.createMany({ data: rows });
      const redis = ctx.app.get<Redis>(REDIS);
      const keys = await redis.keys(`analytics:dash:${asker.userId}:*`);
      if (keys.length) await redis.del(...keys);

      const url = `/v1/analytics/me/dashboard?from=${addDays(today, -89)}&to=${today}&compare=true`;
      let t = performance.now();
      const first = await ctx.http.get(url).set(as(asker)).expect(200);
      const uncached = performance.now() - t;
      t = performance.now();
      await ctx.http.get(url).set(as(asker)).expect(200);
      const cached = performance.now() - t;
      expect(first.body.kpis[0]).toMatchObject({ value: 450, previous: 450 });
      expect(uncached, `computed from rollups in ${uncached.toFixed(0)} ms`).toBeLessThan(500);
      expect(cached, `served from cache in ${cached.toFixed(0)} ms`).toBeLessThan(100);

      t = performance.now();
      await ctx.http
        .get('/v1/admin/analytics/overview')
        .query({ from: start, to: today })
        .set(as(admin))
        .expect(200);
      const platform = performance.now() - t;
      expect(platform, `platform overview in ${platform.toFixed(0)} ms`).toBeLessThan(500);
    });

    it('never shows one member another member’s dashboard', async () => {
      await fresh();
      const mine = await ctx.http.get('/v1/analytics/me/dashboard').set(as(holder)).expect(200);
      expect(mine.body.kpis[0].value).toBe(1);
      const theirs = await ctx.http.get('/v1/analytics/me/dashboard').set(as(asker)).expect(200);
      // The rollup rebuilt today from real events (no views), so 29 seeded days of 5 remain.
      expect(theirs.body.kpis[0].value).toBe(145);
      await ctx.http.get('/v1/analytics/me/dashboard').expect(401);
    });
  });
});
