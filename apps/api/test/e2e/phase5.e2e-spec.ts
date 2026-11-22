import type { MasterLookups } from '@rnp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RolesService } from '../../src/core/users/roles.service.js';
import { MasterDataService } from '../../src/modules/masterdata/masterdata.service.js';
import { createTestApp, waitFor, type SignedIn, type TestContext } from '../helpers/test-app.js';

describe('Phase 5: admin and super admin tools', () => {
  let ctx: TestContext;
  let root: SignedIn;
  let admin: SignedIn;
  let spammer: SignedIn;
  let alice: SignedIn;
  let bob: SignedIn;
  let lookups: MasterLookups;
  let lntId: string;
  let askId: string;
  /** Every admin response, checked for contact details at the end. */
  const adminResponses: string[] = [];

  const as = (user: SignedIn) => ({ authorization: `Bearer ${user.accessToken}` });
  const seen = <T extends { body: unknown }>(res: T): T => {
    adminResponses.push(JSON.stringify(res.body));
    return res;
  };

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.app.get(MasterDataService).seedReferenceData();
    root = await ctx.signInAsSuperAdmin('root@example.com');
    admin = await ctx.signIn('admin@example.com');
    await ctx.app.get(RolesService).grant(admin.userId, 'ADMIN', null);
    [spammer, alice, bob] = await Promise.all(
      ['spammer', 'alice', 'bob'].map((name) => ctx.signIn(`${name}@example.com`)),
    );
    for (const [user, fullName] of [
      [spammer, 'Sam Spammer'],
      [alice, 'Alice Shah'],
      [bob, 'Bob Patel'],
    ] as const) {
      await ctx.http.patch('/v1/me/profile').set(as(user)).send({ fullName }).expect(200);
    }
    await ctx.settings.update({ 'network.min_connections_to_ask': 0 }, null);
    lookups = (await ctx.http.get('/v1/master/lookups').expect(200)).body;
    lntId = (
      await ctx.http
        .post('/v1/admin/master/companies')
        .set(as(root))
        .send({ name: 'Larsen & Toubro', aliases: ['L&T'] })
        .expect(201)
    ).body.id;
    askId = (
      await ctx.http
        .post('/v1/asks')
        .set(as(spammer))
        .send({
          companyId: lntId,
          purpose: 'BUY CHEAP WATCHES AT spam.example.com !!!',
          visibility: 'PUBLIC',
        })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('splits the admin and super admin sections by permission', async () => {
    const adminUi = await ctx.http.get('/v1/ui/extensions').set(as(admin)).expect(200);
    const adminPages = adminUi.body.slots.adminPage.map((p: { href: string }) => p.href);
    expect(adminPages).toEqual(
      expect.arrayContaining([
        '/admin',
        '/admin/users',
        '/admin/moderation',
        '/admin/support',
        '/admin/announcements',
        '/admin/companies',
        '/admin/lists',
        '/admin/groups',
        '/admin/points',
      ]),
    );
    expect(adminUi.body.slots.superAdminPage).toEqual([]);

    const rootUi = await ctx.http.get('/v1/ui/extensions').set(as(root)).expect(200);
    expect(rootUi.body.slots.superAdminPage.map((p: { href: string }) => p.href)).toEqual([
      '/superadmin',
      '/superadmin/admins',
      '/superadmin/roles',
      '/superadmin/revenue',
      '/superadmin/plans',
      '/superadmin/coupons',
      '/superadmin/payment-methods',
      '/superadmin/modules',
      '/superadmin/settings',
      '/superadmin/templates',
      '/superadmin/audit',
      '/superadmin/events',
    ]);
  });

  it('lists admins and verifies members', async () => {
    const admins = await ctx.http
      .get('/v1/admin/users')
      .query({ role: 'ADMIN' })
      .set(as(root))
      .expect(200);
    expect(admins.body.items.map((u: { email: string }) => u.email)).toEqual(['admin@example.com']);

    await ctx.http
      .patch(`/v1/admin/users/${alice.userId}/verification`)
      .set(as(bob))
      .send({ verified: true })
      .expect(403);
    await ctx.http
      .patch(`/v1/admin/users/${alice.userId}/verification`)
      .set(as(admin))
      .send({ verified: true })
      .expect(200);
    const profile = await ctx.http.get(`/v1/people/${alice.userId}`).set(as(bob)).expect(200);
    expect(profile.body.verified).toBe(true);
    const audit = await ctx.db.auditLog.count({ where: { action: 'user.verified' } });
    expect(audit).toBe(1);
  });

  it('lets members report content once, never their own', async () => {
    const report = { targetType: 'ASK', targetId: askId, reason: 'SPAM', details: 'Advert' };
    await ctx.http.post('/v1/reports').set(as(alice)).send(report).expect(201);
    const twice = await ctx.http.post('/v1/reports').set(as(alice)).send(report).expect(409);
    expect(twice.body.code).toBe('ALREADY_REPORTED');
    await ctx.http
      .post('/v1/reports')
      .set(as(bob))
      .send({ ...report, reason: 'FAKE' })
      .expect(201);
    const own = await ctx.http.post('/v1/reports').set(as(spammer)).send(report).expect(400);
    expect(own.body.code).toBe('OWN_CONTENT');
    await ctx.http
      .post('/v1/reports')
      .set(as(alice))
      .send({ ...report, targetType: 'CONNECTION' })
      .expect(400);
  });

  it('upholds a report: takes the ask down, penalises the owner once, tells reporters', async () => {
    await ctx.http.get('/v1/admin/reports').set(as(bob)).expect(403);
    const queue = seen(await ctx.http.get('/v1/admin/reports').set(as(admin)).expect(200));
    expect(queue.body.total).toBe(2);
    expect(queue.body.items[0]).toMatchObject({
      reason: 'SPAM',
      reporter: { name: 'Alice Shah' },
      openReportsOnTarget: 2,
      target: {
        type: 'ASK',
        title: 'at Larsen & Toubro',
        text: expect.stringContaining('CHEAP WATCHES'),
        owner: { name: 'Sam Spammer' },
        visible: true,
      },
    });

    const resolved = await ctx.http
      .post(`/v1/admin/reports/${queue.body.items[0].id}/resolve`)
      .set(as(admin))
      .send({ outcome: 'UPHELD', takeDown: true, penalize: true, note: 'Advertising' })
      .expect(200);
    expect(resolved.body.resolved).toBe(2);

    const publicAsks = await ctx.http.get('/v1/public/asks').expect(200);
    expect(publicAsks.body.items).toEqual([]);
    const mine = await ctx.http.get(`/v1/asks/${askId}`).set(as(spammer)).expect(200);
    expect(mine.body.status).toBe('CLOSED');
    await waitFor(async () => {
      const me = await ctx.http.get('/v1/points/me').set(as(spammer)).expect(200);
      return me.body.points === -20;
    }, 'spam penalty');
    await waitFor(
      () =>
        ctx.db.notification.findFirst({
          where: { userId: bob.userId, type: 'admin.report_reviewed' },
        }),
      'report reviewed notification',
    );
    expect(await ctx.db.auditLog.count({ where: { action: 'moderation.report_upheld' } })).toBe(1);
  });

  it('dismisses reports and blocks reported members when upheld', async () => {
    await ctx.http
      .post('/v1/reports')
      .set(as(alice))
      .send({ targetType: 'MEMBER', targetId: spammer.userId, reason: 'SPAM' })
      .expect(201);
    const queue = await ctx.http.get('/v1/admin/reports').set(as(admin)).expect(200);
    const member = queue.body.items.find((r: { targetType: string }) => r.targetType === 'MEMBER');
    expect(member.target).toMatchObject({
      title: 'Sam Spammer',
      href: `/people/${spammer.userId}`,
    });
    await ctx.http
      .post(`/v1/admin/reports/${member.id}/resolve`)
      .set(as(admin))
      .send({ outcome: 'UPHELD', takeDown: true })
      .expect(200);
    const user = await ctx.http.get(`/v1/admin/users/${spammer.userId}`).set(as(admin)).expect(200);
    expect(user.body.status).toBe('BLOCKED');
    const again = await ctx.http
      .post(`/v1/admin/reports/${member.id}/resolve`)
      .set(as(admin))
      .send({ outcome: 'DISMISSED' })
      .expect(409);
    expect(again.body.code).toBe('REPORT_RESOLVED');
  });

  it('reviews Browse listings without ever showing contact details', async () => {
    const connection = await ctx.http
      .post('/v1/connections')
      .set(as(bob))
      .send({
        companyId: lntId,
        contactName: 'Kiran Desai',
        contactPhone: '+919812345678',
        contactConsent: true,
        notes: 'Private note',
        listInBrowse: true,
        listingConsent: true,
      })
      .expect(201);
    const types = await ctx.http.get('/v1/admin/moderation/types').set(as(admin)).expect(200);
    expect(types.body.items.map((t: { type: string }) => t.type).sort()).toEqual([
      'ASK',
      'BROWSE_LISTING',
      'CARD',
      'MEMBER',
      'MESSAGE',
      'TESTIMONIAL',
    ]);
    const listings = seen(
      await ctx.http.get('/v1/admin/moderation/BROWSE_LISTING/recent').set(as(admin)).expect(200),
    );
    expect(listings.body.items).toEqual([
      expect.objectContaining({
        id: connection.body.id,
        title: 'Kiran Desai',
        text: 'Larsen & Toubro',
        owner: expect.objectContaining({ name: 'Bob Patel' }),
      }),
    ]);
    await ctx.http
      .post(`/v1/admin/moderation/BROWSE_LISTING/${connection.body.id}/take-down`)
      .set(as(admin))
      .send({ reason: 'Listed without consent' })
      .expect(204);
    const browse = await ctx.http.get('/v1/public/browse').query({ q: 'kiran' }).expect(200);
    expect(browse.body.items).toEqual([]);
  });

  it('shows platform announcements while they are current', async () => {
    await ctx.http
      .post('/v1/admin/announcements')
      .set(as(bob))
      .send({ title: 'Hi', body: 'Members cannot' })
      .expect(403);
    const now = await ctx.http
      .post('/v1/admin/announcements')
      .set(as(admin))
      .send({ title: 'Maintenance tonight', body: 'Short downtime at 11 pm.', important: true })
      .expect(201);
    await ctx.http
      .post('/v1/admin/announcements')
      .set(as(admin))
      .send({
        title: 'Later',
        body: 'Not yet',
        startsAt: new Date(Date.now() + 86_400_000).toISOString(),
      })
      .expect(201);
    const current = await ctx.http.get('/v1/announcements/current').set(as(bob)).expect(200);
    expect(current.body.items.map((a: { title: string }) => a.title)).toEqual([
      'Maintenance tonight',
    ]);
    await ctx.http.delete(`/v1/admin/announcements/${now.body.id}`).set(as(admin)).expect(204);
    const after = await ctx.http.get('/v1/announcements/current').set(as(bob)).expect(200);
    expect(after.body.items).toEqual([]);
  });

  it('runs support tickets between a member and the support team', async () => {
    const ticket = await ctx.http
      .post('/v1/support/tickets')
      .set(as(alice))
      .send({ subject: 'Cannot add my chapter', category: 'GROUPS', body: 'It fails.' })
      .expect(201);
    expect(ticket.body).toMatchObject({ status: 'OPEN', messages: [{ fromStaff: false }] });
    await ctx.http.get(`/v1/support/tickets/${ticket.body.id}`).set(as(bob)).expect(404);

    const queue = await ctx.http.get('/v1/admin/support/tickets').set(as(admin)).expect(200);
    expect(queue.body.items.map((t: { id: string }) => t.id)).toEqual([ticket.body.id]);
    const answered = await ctx.http
      .post(`/v1/admin/support/tickets/${ticket.body.id}/messages`)
      .set(as(admin))
      .send({ body: 'Fixed. Please try again.' })
      .expect(201);
    expect(answered.body.status).toBe('ANSWERED');
    await waitFor(
      () =>
        ctx.db.notification.findFirst({
          where: { userId: alice.userId, type: 'admin.ticket_reply' },
        }),
      'ticket reply notification',
    );
    const view = await ctx.http
      .get(`/v1/support/tickets/${ticket.body.id}`)
      .set(as(alice))
      .expect(200);
    expect(view.body.messages[1]).toMatchObject({ fromStaff: true, authorName: 'Support team' });

    const reply = await ctx.http
      .post(`/v1/support/tickets/${ticket.body.id}/messages`)
      .set(as(alice))
      .send({ body: 'Works now, thanks.' })
      .expect(201);
    expect(reply.body.status).toBe('OPEN');
    const closed = await ctx.http
      .post(`/v1/support/tickets/${ticket.body.id}/close`)
      .set(as(alice))
      .expect(200);
    expect(closed.body.status).toBe('CLOSED');
  });

  it('manages companies: edit, verify, aliases and merging duplicates', async () => {
    const dup = await ctx.http
      .post('/v1/master/companies')
      .set(as(alice))
      .send({ name: 'Larsen and Toubro Limited Vadodara' })
      .expect(201);
    expect(dup.body.isVerified).toBe(false);
    await ctx.http
      .post('/v1/me/companies')
      .set(as(alice))
      .send({ companyId: dup.body.id })
      .expect(201);
    await ctx.http
      .post('/v1/me/companies')
      .set(as(bob))
      .send({ companyId: dup.body.id })
      .expect(201);
    await ctx.http.post('/v1/me/companies').set(as(bob)).send({ companyId: lntId }).expect(201);

    const unverified = await ctx.http
      .get('/v1/admin/master/companies')
      .query({ unverified: true })
      .set(as(admin))
      .expect(200);
    expect(unverified.body.items.map((c: { id: string }) => c.id)).toContain(dup.body.id);

    const merged = await ctx.http
      .post(`/v1/admin/master/companies/${dup.body.id}/merge`)
      .set(as(admin))
      .send({ intoId: lntId })
      .expect(200);
    expect(merged.body.aliases.map((a: { alias: string }) => a.alias)).toEqual(
      expect.arrayContaining(['Larsen & Toubro', 'L&T', 'Larsen and Toubro Limited Vadodara']),
    );
    expect(merged.body.members).toBe(2); // Alice moved over; Bob kept one link
    const search = await ctx.http
      .get('/v1/master/companies')
      .query({ q: 'larsen and toubro limited vadodara' })
      .expect(200);
    expect(search.body.items[0].id).toBe(lntId);
    await ctx.http
      .post(`/v1/admin/master/companies/${dup.body.id}/merge`)
      .set(as(admin))
      .send({ intoId: lntId })
      .expect(409);

    const edited = await ctx.http
      .patch(`/v1/admin/master/companies/${lntId}`)
      .set(as(admin))
      .send({ website: 'https://www.larsentoubro.com', isVerified: true })
      .expect(200);
    expect(edited.body).toMatchObject({
      isVerified: true,
      website: 'https://www.larsentoubro.com',
    });
    const alias = edited.body.aliases.find((a: { alias: string }) => a.alias === 'L&T');
    await ctx.http
      .delete(`/v1/admin/master/companies/${lntId}/aliases/${alias.id}`)
      .set(as(admin))
      .expect(200);
  });

  it('edits the lookup lists', async () => {
    const created = await ctx.http
      .post('/v1/admin/master/lookups/categories')
      .set(as(admin))
      .send({ name: 'Dental Clinics' })
      .expect(201);
    await ctx.http
      .post('/v1/admin/master/lookups/categories')
      .set(as(admin))
      .send({ name: 'Dental Clinics' })
      .expect(409);
    await ctx.http
      .patch(`/v1/admin/master/lookups/categories/${created.body.id}`)
      .set(as(admin))
      .send({ name: 'Dentists' })
      .expect(200);
    await ctx.http
      .post('/v1/admin/master/lookups/cities')
      .set(as(admin))
      .send({ name: 'Bharuch', state: 'Gujarat' })
      .expect(201);
    await ctx.http
      .post('/v1/admin/master/lookups/seniority-levels')
      .set(as(admin))
      .send({ name: 'Intern' })
      .expect(400);
    await ctx.http
      .post('/v1/admin/master/lookups/planets')
      .set(as(admin))
      .send({ name: 'Mars' })
      .expect(400);
    let lists = (await ctx.http.get('/v1/master/lookups').expect(200)).body as MasterLookups;
    expect(lists.businessCategories.map((c) => c.name)).toContain('Dentists');
    expect(lists.cities.map((c) => c.name)).toContain('Bharuch');

    await ctx.http
      .delete(`/v1/admin/master/lookups/categories/${created.body.id}`)
      .set(as(admin))
      .expect(204);
    lists = (await ctx.http.get('/v1/master/lookups').expect(200)).body as MasterLookups;
    expect(lists.businessCategories.map((c) => c.name)).not.toContain('Dentists');
    expect(lookups.businessCategories.length).toBeGreaterThan(10);
  });

  it('shows platform statistics to admins', async () => {
    await ctx.http.get('/v1/admin/stats').set(as(bob)).expect(403);
    const stats = seen(await ctx.http.get('/v1/admin/stats').set(as(admin)).expect(200));
    expect(stats.body).toMatchObject({
      users: { blocked: 1, verified: 1 },
      network: { asks: 1, openAsks: 0 },
      moderation: { openReports: 0 },
      support: { openTickets: 0 },
    });
    expect(stats.body.users.total).toBeGreaterThanOrEqual(5);
  });

  it('never shows contact details of a Give to admins', () => {
    expect(adminResponses.length).toBeGreaterThan(2);
    for (const body of adminResponses) {
      expect(body).not.toContain('9812345678');
      expect(body).not.toContain('Private note');
    }
  });
});
