import type { BusinessGroupView, MasterLookups } from '@rnp/shared';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RolesService } from '../../src/core/users/roles.service.js';
import { MasterDataService } from '../../src/modules/masterdata/masterdata.service.js';
import { createTestApp, waitFor, type SignedIn, type TestContext } from '../helpers/test-app.js';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(32, 1),
]);

describe('Phase 4: points, testimonials and group spaces', () => {
  let ctx: TestContext;
  let root: SignedIn;
  let admin: SignedIn;
  let asker: SignedIn;
  let holder: SignedIn;
  let other: SignedIn;
  let lookups: MasterLookups;
  let bni: BusinessGroupView;
  let firstIntroId: string;

  const as = (user: SignedIn) => ({ authorization: `Bearer ${user.accessToken}` });
  const city = (name: string) => lookups.cities.find((c) => c.name === name)!.id;

  async function company(name: string): Promise<string> {
    const res = await ctx.http
      .post('/v1/admin/master/companies')
      .set(as(root))
      .send({ name })
      .expect(201);
    return res.body.id;
  }

  async function points(user: SignedIn): Promise<number> {
    return (await ctx.http.get('/v1/points/me').set(as(user)).expect(200)).body.points;
  }

  async function waitForPoints(user: SignedIn, expected: number): Promise<void> {
    await waitFor(async () => (await points(user)) === expected, `${expected} points`);
  }

  /** The holder knows someone at a new company, the asker asks for it, the holder accepts. */
  async function introduce(): Promise<string> {
    const companyId = await company(`Company ${Math.random().toString(36).slice(2, 8)}`);
    await ctx.http.post('/v1/connections').set(as(holder)).send({ companyId }).expect(201);
    const ask = await ctx.http
      .post('/v1/asks')
      .set(as(asker))
      .send({ companyId, purpose: 'We would like to supply packaging material.' })
      .expect(201);
    const match = await waitFor(async () => {
      const res = await ctx.http.get('/v1/matches/incoming').set(as(holder)).expect(200);
      return res.body.items.find((m: { ask: { id: string } }) => m.ask.id === ask.body.id);
    }, 'match');
    const intro = await ctx.http.post(`/v1/matches/${match.id}/accept`).set(as(holder)).expect(200);
    return intro.body.id;
  }

  async function outcomes(introId: string, askerOutcome: string, holderOutcome: string) {
    await ctx.http
      .post(`/v1/introductions/${introId}/outcome`)
      .set(as(asker))
      .send({
        outcome: askerOutcome,
        ...(askerOutcome === 'BUSINESS_CLOSED' ? { dealValue: 250000 } : {}),
      })
      .expect(200);
    await ctx.http
      .post(`/v1/introductions/${introId}/outcome`)
      .set(as(holder))
      .send({ outcome: holderOutcome })
      .expect(200);
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.app.get(MasterDataService).seedReferenceData();
    root = await ctx.signInAsSuperAdmin('root@example.com');
    admin = await ctx.signIn('admin@example.com');
    await ctx.app.get(RolesService).grant(admin.userId, 'ADMIN', null);
    [asker, holder, other] = await Promise.all(
      ['asker', 'holder', 'other'].map((name) => ctx.signIn(`${name}@example.com`)),
    );
    for (const [user, fullName] of [
      [asker, 'Asha Asker'],
      [holder, 'Hari Holder'],
      [other, 'Om Other'],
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

  it('awards points only when both members confirm, plus business closed', async () => {
    firstIntroId = await introduce();
    await waitForPoints(holder, 5); // accepted
    await outcomes(firstIntroId, 'BUSINESS_CLOSED', 'BUSINESS_CLOSED');
    await waitForPoints(holder, 65); // + introduction confirmed (10) + business closed (50)
    expect(await points(asker)).toBe(0);

    // One side saying "nothing came of it" earns nothing beyond the accept.
    const second = await introduce();
    await outcomes(second, 'NO_RESULT', 'INTRO_DONE');
    await waitForPoints(holder, 70);

    const history = await ctx.http.get('/v1/points/history').set(as(holder)).expect(200);
    expect(history.body.items.map((e: { rule: string }) => e.rule).sort()).toEqual([
      'BUSINESS_CLOSED',
      'INTRO_ACCEPTED',
      'INTRO_ACCEPTED',
      'INTRO_GIVEN',
    ]);
    expect(history.body.items[0].counterpart).toMatchObject({ name: 'Asha Asker' });
  });

  it('caps points from the same member per month', async () => {
    await ctx.settings.update({ 'points.pair_monthly_cap': 80 }, null);
    const third = await introduce();
    await waitForPoints(holder, 75); // accepted: 5 more, 75 of 80 used
    await outcomes(third, 'INTRO_DONE', 'INTRO_DONE');
    await waitForPoints(holder, 80); // introduction worth 10, only 5 left under the cap
    const capped = await ctx.http.get('/v1/points/history').set(as(holder)).expect(200);
    expect(capped.body.items[0]).toMatchObject({ rule: 'INTRO_GIVEN', points: 5 });
    expect(capped.body.items[0].note).toMatch(/Monthly limit/);
    await ctx.settings.update({ 'points.pair_monthly_cap': 100 }, null);
  });

  it('awards the profile bonus once the profile is complete', async () => {
    const add = await ctx.http
      .post('/v1/me/companies')
      .set(as(other))
      .send({ name: 'Other Traders' })
      .expect(201);
    expect(add.body.items).toHaveLength(1);
    await ctx.http
      .patch('/v1/me/profile')
      .set(as(other))
      .send({ designation: 'Owner', cityId: city('Surat') })
      .expect(200);
    expect(await points(other)).toBe(0); // no photo yet
    await ctx.http
      .put('/v1/me/photo')
      .set(as(other))
      .attach('file', PNG, { filename: 'me.png', contentType: 'image/png' })
      .expect(200);
    await waitForPoints(other, 10);
    await ctx.http.patch('/v1/me/profile').set(as(other)).send({ bio: 'Updated' }).expect(200);
    await ctx.http.patch('/v1/me/profile').set(as(other)).send({ bio: 'Again' }).expect(200);
    // Still 10 after later updates (each event handled once).
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await points(other)).toBe(10);
  });

  it('gives a streak bonus when a member also earned last month', async () => {
    const lastMonth = new Date();
    lastMonth.setUTCDate(1);
    lastMonth.setUTCMonth(lastMonth.getUTCMonth() - 1);
    await ctx.db.pointsEntry.create({
      data: {
        userId: other.userId,
        rule: 'INTRO_GIVEN',
        points: 10,
        idempotencyKey: 'test-last-month',
        createdAt: lastMonth,
      },
    });
    // Other accepts an introduction this month.
    const companyId = await company('Streak Industries');
    await ctx.http.post('/v1/connections').set(as(other)).send({ companyId }).expect(201);
    const ask = await ctx.http
      .post('/v1/asks')
      .set(as(asker))
      .send({ companyId, purpose: 'Looking for the maintenance head.' })
      .expect(201);
    const match = await waitFor(async () => {
      const res = await ctx.http.get('/v1/matches/incoming').set(as(other)).expect(200);
      return res.body.items.find((m: { ask: { id: string } }) => m.ask.id === ask.body.id);
    }, 'match');
    await ctx.http.post(`/v1/matches/${match.id}/accept`).set(as(other)).expect(200);
    await waitForPoints(other, 10 + 10 + 5 + 5); // profile + last month + accept + streak
    const me = await ctx.http.get('/v1/points/me').set(as(other)).expect(200);
    expect(me.body.byRule).toEqual(expect.arrayContaining([{ rule: 'MONTHLY_STREAK', points: 5 }]));
    expect(me.body.rankInCity).toBe(1);
  });

  it('keeps the ledger append-only; admins adjust and reverse with an audit trail', async () => {
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try {
      await expect(client.query('UPDATE points_ledger SET points = 1000')).rejects.toThrow(
        /append-only/,
      );
    } finally {
      await client.end();
    }

    await ctx.http
      .post('/v1/admin/points/adjust')
      .set(as(holder))
      .send({ userId: holder.userId, rule: 'ADMIN_ADJUSTMENT', points: 500, note: 'Please' })
      .expect(403);
    const before = await points(holder);
    const spam = await ctx.http
      .post('/v1/admin/points/adjust')
      .set(as(admin))
      .send({ userId: holder.userId, rule: 'SPAM_REPORT_UPHELD', note: 'Spam asks reported' })
      .expect(201);
    expect(spam.body.points).toBe(before - 20);

    const entries = await ctx.http
      .get('/v1/admin/points/entries')
      .query({ userId: holder.userId })
      .set(as(admin))
      .expect(200);
    const business = entries.body.items.find((e: { rule: string }) => e.rule === 'BUSINESS_CLOSED');
    const reversed = await ctx.http
      .post(`/v1/admin/points/entries/${business.id}/reverse`)
      .set(as(admin))
      .send({ note: 'Deal was cancelled' })
      .expect(200);
    expect(reversed.body.points).toBe(before - 20 - 50);
    await ctx.http
      .post(`/v1/admin/points/entries/${business.id}/reverse`)
      .set(as(admin))
      .send({ note: 'Again' })
      .expect(409);
    const audit = await ctx.db.auditLog.count({ where: { action: { startsWith: 'points.' } } });
    expect(audit).toBe(2);

    // Rebuilding finds nothing missing: every introduction already has its entries.
    const rebuilt = await ctx.http.post('/v1/admin/points/rebuild').set(as(admin)).expect(200);
    expect(rebuilt.body.added).toBe(0);
  });

  it('shows levels and the next level on My points', async () => {
    // The holder is at 10 points after the spam penalty and the reversal.
    expect(await points(holder)).toBe(10);
    await ctx.settings.update({ 'points.level_silver': 5 }, null);
    const me = await ctx.http.get('/v1/points/me').set(as(holder)).expect(200);
    expect(me.body).toMatchObject({ level: 'SILVER', nextLevel: { level: 'GOLD', points: 300 } });
    expect(me.body.rules).toEqual(expect.arrayContaining([{ rule: 'INTRO_GIVEN', points: 10 }]));
  });

  it('lets the asker write a testimonial that shows after the holder approves it', async () => {
    const notAsker = await ctx.http
      .post('/v1/testimonials')
      .set(as(holder))
      .send({ introductionId: firstIntroId, rating: 5, text: 'Writing about myself.' })
      .expect(404);
    expect(notAsker.body.code).toBe('INTRODUCTION_NOT_FOUND');
    await ctx.http
      .post('/v1/testimonials')
      .set(as(asker))
      .send({ introductionId: firstIntroId, rating: 6, text: 'Too many stars here.' })
      .expect(400);

    const before = await points(holder);
    const written = await ctx.http
      .post('/v1/testimonials')
      .set(as(asker))
      .send({
        introductionId: firstIntroId,
        rating: 5,
        text: 'Hari introduced us to the purchase head within a week.',
        dealValue: 250000,
      })
      .expect(201);
    expect(written.body).toMatchObject({ status: 'PENDING', subject: { name: 'Hari Holder' } });
    await ctx.http
      .post('/v1/testimonials')
      .set(as(asker))
      .send({ introductionId: firstIntroId, rating: 4, text: 'A second one for the same.' })
      .expect(409);

    // Not visible before approval.
    const hidden = await ctx.http
      .get(`/v1/people/${holder.userId}/testimonials`)
      .set(as(other))
      .expect(200);
    expect(hidden.body.items).toEqual([]);

    await ctx.http.post(`/v1/testimonials/${written.body.id}/approve`).set(as(asker)).expect(404);
    await ctx.http.post(`/v1/testimonials/${written.body.id}/approve`).set(as(holder)).expect(200);
    await waitForPoints(holder, before + 20);

    const shown = await ctx.http
      .get(`/v1/people/${holder.userId}/testimonials`)
      .set(as(other))
      .expect(200);
    expect(shown.body.rating).toEqual({ count: 1, average: 5 });
    expect(shown.body.items[0].text).toMatch(/purchase head/);
    const profile = await ctx.http.get(`/v1/people/${holder.userId}`).set(as(other)).expect(200);
    expect(profile.body.rating).toEqual({ count: 1, average: 5 });

    // Admins feature approved testimonials on the home page.
    await ctx.http
      .post(`/v1/admin/testimonials/${written.body.id}/feature`)
      .set(as(holder))
      .send({ featured: true })
      .expect(403);
    await ctx.http
      .post(`/v1/admin/testimonials/${written.body.id}/feature`)
      .set(as(admin))
      .send({ featured: true })
      .expect(200);
    const featured = await ctx.http.get('/v1/public/testimonials/featured').expect(200);
    expect(featured.body.items.map((t: { id: string }) => t.id)).toEqual([written.body.id]);
  });

  it('opens group spaces to verified members with announcements by admins', async () => {
    const membership = await ctx.http
      .post('/v1/me/memberships')
      .set(as(holder))
      .send({ groupId: bni.id, chapterName: 'Vadodara Titans', cityId: city('Vadodara') })
      .expect(201);
    const pending = await ctx.http.get(`/v1/groups/${bni.id}`).set(as(holder)).expect(200);
    expect(pending.body).toMatchObject({
      canRead: false,
      canPost: false,
      myMembership: { status: 'PENDING', chapterName: 'Vadodara Titans' },
    });
    await ctx.http.get(`/v1/groups/${bni.id}/announcements`).set(as(holder)).expect(403);

    await ctx.http
      .post(`/v1/admin/master/memberships/${membership.body.items[0].id}/verify`)
      .set(as(admin))
      .send({})
      .expect(201);
    const space = await ctx.http.get(`/v1/groups/${bni.id}`).set(as(holder)).expect(200);
    expect(space.body).toMatchObject({ canRead: true, verifiedMembers: 1 });
    const chapter = space.body.cities[0].chapters[0];
    expect(chapter).toMatchObject({ name: 'Vadodara Titans', verifiedMembers: 1 });

    await ctx.http
      .post(`/v1/groups/${bni.id}/announcements`)
      .set(as(holder))
      .send({ title: 'Hello', body: 'Members cannot post' })
      .expect(403);
    await ctx.http
      .post(`/v1/groups/${bni.id}/announcements`)
      .set(as(admin))
      .send({ title: 'Visitors day', body: 'Bring a guest on Thursday.', chapterId: chapter.id })
      .expect(201);
    await ctx.http
      .post(`/v1/groups/${bni.id}/announcements`)
      .set(as(admin))
      .send({ title: 'Surat only', body: 'For Surat chapters.', cityId: city('Surat') })
      .expect(400); // BNI has no chapter in Surat yet

    const list = await ctx.http
      .get(`/v1/groups/${bni.id}/announcements`)
      .set(as(holder))
      .expect(200);
    expect(list.body.items).toEqual([
      expect.objectContaining({ title: 'Visitors day', chapterName: 'Vadodara Titans' }),
    ]);
    await waitFor(
      () =>
        ctx.db.notification.findFirst({
          where: { userId: holder.userId, type: 'groups.announcement' },
        }),
      'announcement notification',
    );

    // Directory, asks feed and leaderboard of the space use the group filter.
    const directory = await ctx.http
      .get('/v1/people')
      .query({ groupId: bni.id, chapterId: chapter.id })
      .set(as(other))
      .expect(200);
    expect(directory.body.items.map((m: { userId: string }) => m.userId)).toEqual([holder.userId]);
    const top = await ctx.http.get('/v1/public/leaderboard').query({ groupId: bni.id }).expect(200);
    expect(top.body.items.map((e: { person: { userId: string } }) => e.person.userId)).toEqual([
      holder.userId,
    ]);
    const asks = await ctx.http.get('/v1/public/asks').query({ groupId: bni.id }).expect(200);
    expect(asks.body.items).toEqual([]); // the holder has no public asks
  });

  it('filters the member directory by level and points', async () => {
    const silver = await ctx.http
      .get('/v1/people')
      .query({ level: 'SILVER' })
      .set(as(asker))
      .expect(200);
    expect(silver.body.items.map((m: { userId: string }) => m.userId)).toEqual(
      expect.arrayContaining([holder.userId, other.userId]),
    );
    expect(silver.body.items.every((m: { points: number }) => m.points >= 5)).toBe(true);
    // Holder: 10 + testimonial 20 = 30. Other: profile, last month, accept and streak = 30.
    const thirty = await ctx.http
      .get('/v1/people')
      .query({ minPoints: 30 })
      .set(as(asker))
      .expect(200);
    expect(thirty.body.items.map((m: { userId: string }) => m.userId).sort()).toEqual(
      [holder.userId, other.userId].sort(),
    );
    const more = await ctx.http
      .get('/v1/people')
      .query({ minPoints: 31 })
      .set(as(asker))
      .expect(200);
    expect(more.body.items).toEqual([]);
  });
});
