import type { BusinessGroupView, MasterLookups } from '@rnp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RolesService } from '../../src/core/users/roles.service.js';
import { MasterDataService } from '../../src/modules/masterdata/masterdata.service.js';
import { createTestApp, waitFor, type SignedIn, type TestContext } from '../helpers/test-app.js';

/** The 8-byte PNG signature followed by filler: enough for type detection. */
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64, 1),
]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 2)]);

describe('Members: photos, logos, groups, categories, connections and points', () => {
  let ctx: TestContext;
  let root: SignedIn;
  let admin: SignedIn;
  let asha: SignedIn; // asker
  let bhavin: SignedIn; // knows a pharmacy owner in Vadodara
  let chirag: SignedIn; // lists Pharmacies on his profile
  let lookups: MasterLookups;
  let bniId: string;
  let lntId: string;

  const as = (user: SignedIn) => ({ authorization: `Bearer ${user.accessToken}` });
  const category = (name: string) => lookups.businessCategories.find((c) => c.name === name)!.id;
  const city = (name: string) => lookups.cities.find((c) => c.name === name)!.id;

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.app.get(MasterDataService).seedReferenceData();
    root = await ctx.signInAsSuperAdmin('root@example.com');
    admin = await ctx.signIn('admin@example.com');
    await ctx.app.get(RolesService).grant(admin.userId, 'ADMIN', null);
    [asha, bhavin, chirag] = await Promise.all(
      ['asha', 'bhavin', 'chirag'].map((name) => ctx.signIn(`${name}@example.com`)),
    );
    for (const [user, fullName] of [
      [asha, 'Asha Shah'],
      [bhavin, 'Bhavin Patel'],
      [chirag, 'Chirag Mehta'],
    ] as const) {
      await ctx.http.patch('/v1/me/profile').set(as(user)).send({ fullName }).expect(200);
    }
    lookups = (await ctx.http.get('/v1/master/lookups').expect(200)).body;
    const groups = (await ctx.http.get('/v1/master/groups').expect(200)).body.items;
    bniId = groups.find((g: BusinessGroupView) => g.name === 'BNI').id;
    lntId = (
      await ctx.http
        .post('/v1/admin/master/companies')
        .set(as(root))
        .send({ name: 'Larsen & Toubro', aliases: ['L&T'] })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('lists business categories in the public lookups', () => {
    expect(lookups.businessCategories.map((c) => c.name)).toEqual(
      expect.arrayContaining(['Schools', 'Hospitals', 'Pharmacies', 'Real Estate']),
    );
  });

  it('uploads a profile photo and serves it; rejects files that are not images', async () => {
    const me = await ctx.http
      .put('/v1/me/photo')
      .set(as(asha))
      .attach('file', PNG, { filename: 'me.png', contentType: 'image/png' })
      .expect(200);
    const photoId = me.body.profile.photoFileId as string;
    expect(photoId).toMatch(/^[0-9a-f-]{36}$/);

    const image = await ctx.http.get(`/v1/files/${photoId}`).expect(200);
    expect(image.headers['content-type']).toBe('image/png');
    expect(Buffer.compare(image.body as Buffer, PNG)).toBe(0);

    const person = await ctx.http.get(`/v1/people/${asha.userId}`).set(as(bhavin)).expect(200);
    expect(person.body.photoUrl).toBe(`/v1/files/${photoId}`);

    // A browser-sent type is not trusted: the bytes decide.
    const fake = await ctx.http
      .put('/v1/me/photo')
      .set(as(asha))
      .attach('file', Buffer.from('<svg onload="alert(1)"/>'), {
        filename: 'x.png',
        contentType: 'image/png',
      })
      .expect(415);
    expect(fake.body.code).toBe('FILE_TYPE_NOT_ALLOWED');
    const missing = await ctx.http.put('/v1/me/photo').set(as(asha)).expect(400);
    expect(missing.body.code).toBe('FILE_REQUIRED');

    // Replacing the photo deletes the old file.
    await ctx.http
      .put('/v1/me/photo')
      .set(as(asha))
      .attach('file', JPEG, { filename: 'me.jpg', contentType: 'image/jpeg' })
      .expect(200);
    await ctx.http.get(`/v1/files/${photoId}`).expect(404);
  });

  it('uploads a logo for my own company only', async () => {
    const added = await ctx.http
      .post('/v1/me/companies')
      .set(as(bhavin))
      .send({ name: 'Patel Pharma Distributors', designation: 'Founder' })
      .expect(201);
    const link = added.body.items[0];
    const withLogo = await ctx.http
      .put(`/v1/me/companies/${link.id}/logo`)
      .set(as(bhavin))
      .attach('file', PNG, { filename: 'logo.png', contentType: 'image/png' })
      .expect(200);
    expect(withLogo.body.items[0].logoUrl).toMatch(/^\/v1\/files\//);

    await ctx.http
      .put(`/v1/me/companies/${link.id}/logo`)
      .set(as(asha))
      .attach('file', PNG, { filename: 'logo.png', contentType: 'image/png' })
      .expect(404);

    const person = await ctx.http.get(`/v1/people/${bhavin.userId}`).set(as(asha)).expect(200);
    expect(person.body.companies).toEqual([
      {
        name: 'Patel Pharma Distributors',
        designation: 'Founder',
        logoUrl: withLogo.body.items[0].logoUrl,
        isPrimary: true,
      },
    ]);
  });

  it('adds a membership with a new chapter; admins verify it and the group logo shows', async () => {
    const added = await ctx.http
      .post('/v1/me/memberships')
      .set(as(asha))
      .send({ groupId: bniId, chapterName: 'BNI Vadodara Titans', cityId: city('Vadodara') })
      .expect(201);
    const membership = added.body.items[0];
    expect(membership).toMatchObject({
      groupName: 'BNI',
      chapterName: 'BNI Vadodara Titans',
      cityName: 'Vadodara',
      status: 'PENDING',
    });

    // The new chapter is listed for everyone; adding it again reuses it.
    const groups = (await ctx.http.get('/v1/master/groups').expect(200)).body.items;
    const bni = groups.find((g: BusinessGroupView) => g.id === bniId) as BusinessGroupView;
    expect(bni.cities.flatMap((c) => c.chapters.map((ch) => ch.name))).toEqual([
      'BNI Vadodara Titans',
    ]);
    const again = await ctx.http
      .post('/v1/me/memberships')
      .set(as(bhavin))
      .send({ groupId: bniId, chapterName: 'bni vadodara titans', cityId: city('Vadodara') })
      .expect(201);
    expect(again.body.items[0].chapterId).toBe(membership.chapterId);

    const noCity = await ctx.http
      .post('/v1/me/memberships')
      .set(as(chirag))
      .send({ groupId: bniId, chapterName: 'Somewhere' })
      .expect(400);
    expect(noCity.body.code).toBe('CITY_REQUIRED');

    // Members cannot verify or upload group logos; Admin (not only Super Admin) can.
    await ctx.http
      .post(`/v1/admin/master/memberships/${membership.id}/verify`)
      .set(as(bhavin))
      .send({})
      .expect(403);
    const pending = await ctx.http.get('/v1/admin/master/memberships').set(as(admin)).expect(200);
    expect(pending.body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: membership.id,
          memberName: 'Asha Shah',
          memberEmail: 'asha@example.com',
        }),
      ]),
    );
    const logo = await ctx.http
      .put(`/v1/admin/master/groups/${bniId}/logo`)
      .set(as(admin))
      .attach('file', PNG, { filename: 'bni.png', contentType: 'image/png' })
      .expect(200);
    expect(logo.body.logoUrl).toMatch(/^\/v1\/files\//);

    // Before verification the badge has no logo.
    const before = await ctx.http.get(`/v1/people/${asha.userId}`).set(as(chirag)).expect(200);
    expect(before.body.badges).toEqual([
      expect.objectContaining({ groupName: 'BNI', verified: false, logoUrl: null }),
    ]);
    await ctx.http
      .post(`/v1/admin/master/memberships/${membership.id}/verify`)
      .set(as(admin))
      .send({ reason: 'Checked the chapter roster' })
      .expect(201);
    const after = await ctx.http.get(`/v1/people/${asha.userId}`).set(as(chirag)).expect(200);
    expect(after.body.badges).toEqual([
      expect.objectContaining({ groupName: 'BNI', verified: true, logoUrl: logo.body.logoUrl }),
    ]);
  });

  it('lets admins add groups, chapters and categories', async () => {
    const group = await ctx.http
      .post('/v1/admin/master/groups')
      .set(as(admin))
      .send({ name: 'Saturday Business Club' })
      .expect(201);
    const withChapter = await ctx.http
      .post(`/v1/admin/master/groups/${group.body.id}/chapters`)
      .set(as(admin))
      .send({ cityId: city('Surat'), name: 'Surat Central' })
      .expect(201);
    expect(withChapter.body.cities[0]).toMatchObject({
      city: { name: 'Surat' },
      chapters: [{ name: 'Surat Central' }],
    });
    await ctx.http
      .post('/v1/admin/master/groups')
      .set(as(admin))
      .send({ name: 'saturday business club' })
      .expect(409);

    const created = await ctx.http
      .post('/v1/admin/master/categories')
      .set(as(admin))
      .send({ name: 'Dental Clinics' })
      .expect(201);
    const refreshed = (await ctx.http.get('/v1/master/lookups').expect(200)).body as MasterLookups;
    expect(refreshed.businessCategories).toContainEqual(created.body);
    lookups = refreshed;
  });

  it('shows categories on profiles and finds members by category', async () => {
    const set = await ctx.http
      .put('/v1/me/categories')
      .set(as(chirag))
      .send({ categoryIds: [category('Pharmacies'), category('Hospitals')] })
      .expect(200);
    expect(set.body.items.map((c: { name: string }) => c.name)).toEqual([
      'Hospitals',
      'Pharmacies',
    ]);
    await ctx.http
      .put('/v1/me/categories')
      .set(as(chirag))
      .send({ categoryIds: ['00000000-0000-4000-8000-000000000000'] })
      .expect(400);

    const person = await ctx.http.get(`/v1/people/${chirag.userId}`).set(as(asha)).expect(200);
    expect(person.body.categories.map((c: { name: string }) => c.name)).toEqual([
      'Hospitals',
      'Pharmacies',
    ]);

    const found = await ctx.http
      .get('/v1/people')
      .query({ categoryId: category('Pharmacies') })
      .set(as(asha))
      .expect(200);
    expect(found.body.items.map((m: { userId: string }) => m.userId)).toEqual([chirag.userId]);
    const byName = await ctx.http
      .get('/v1/people')
      .query({ q: 'bhavin' })
      .set(as(asha))
      .expect(200);
    expect(byName.body.items.map((m: { name: string }) => m.name)).toEqual(['Bhavin Patel']);
    const byCompany = await ctx.http
      .get('/v1/people')
      .query({ q: 'patel pharma' })
      .set(as(asha))
      .expect(200);
    expect(byCompany.body.items.map((m: { name: string }) => m.name)).toEqual(['Bhavin Patel']);
  });

  it('adds connections with location, branch and category, and searches them', async () => {
    const created = await ctx.http
      .post('/v1/connections')
      .set(as(bhavin))
      .send({
        companyId: lntId,
        contactName: 'Kiran Desai',
        contactConsent: true,
        designation: 'Store Manager',
        cityId: city('Vadodara'),
        address: 'Plot 12, GIDC Makarpura, Vadodara 390010',
        branch: 'Makarpura branch',
        categoryId: category('Pharmacies'),
      })
      .expect(201);
    expect(created.body).toMatchObject({
      contactName: 'Kiran Desai',
      designation: 'Store Manager',
      city: { name: 'Vadodara' },
      branch: 'Makarpura branch',
      category: { name: 'Pharmacies' },
      department: null,
      seniorityLevel: null,
    });
    for (const name of ['Schools', 'Hotels and Restaurants']) {
      await ctx.http
        .post('/v1/connections')
        .set(as(bhavin))
        .send({ companyId: lntId, categoryId: category(name) })
        .expect(201);
    }
    const pharmacies = await ctx.http
      .get('/v1/connections')
      .query({ categoryId: category('Pharmacies') })
      .set(as(bhavin))
      .expect(200);
    expect(pharmacies.body.items.map((c: { id: string }) => c.id)).toEqual([created.body.id]);
    const byBranch = await ctx.http
      .get('/v1/connections')
      .query({ q: 'makarpura' })
      .set(as(bhavin))
      .expect(200);
    expect(byBranch.body.total).toBe(1);

    // The directory says how many members know someone in a category, never who.
    const found = await ctx.http
      .get('/v1/people')
      .query({ categoryId: category('Pharmacies') })
      .set(as(asha))
      .expect(200);
    expect(found.body.connectionsInCategory).toBe(1);
    expect(JSON.stringify(found.body)).not.toContain('Kiran Desai');
  });

  it('posts a category ask with urgency 1 to 5 and suggests members; no budget', async () => {
    await ctx.settings.update({ 'network.min_connections_to_ask': 0 }, null);
    const tooUrgent = await ctx.http
      .post('/v1/asks')
      .set(as(asha))
      .send({
        categoryId: category('Pharmacies'),
        purpose: 'We supply medical shelving.',
        urgency: 6,
      })
      .expect(400);
    expect(tooUrgent.body.code).toBe('BAD_REQUEST');
    await ctx.http
      .post('/v1/asks')
      .set(as(asha))
      .send({
        categoryId: category('Pharmacies'),
        purpose: 'We supply medical shelving.',
        budget: 5,
      })
      .expect(400);
    const noTarget = await ctx.http
      .post('/v1/asks')
      .set(as(asha))
      .send({ purpose: 'Anyone who can help, please.' })
      .expect(400);
    expect(noTarget.body.code).toBe('TARGET_REQUIRED');

    const suggestions = await ctx.http
      .get('/v1/people/suggestions')
      .query({ categoryId: category('Pharmacies'), cityId: city('Vadodara') })
      .set(as(asha))
      .expect(200);
    expect(suggestions.body.items.map((m: { userId: string }) => m.userId)).toEqual([
      chirag.userId,
    ]);

    const ask = await ctx.http
      .post('/v1/asks')
      .set(as(asha))
      .send({
        categoryId: category('Pharmacies'),
        cityId: city('Vadodara'),
        purpose: 'We supply medical shelving and want to meet pharmacy owners.',
        urgency: 4,
      })
      .expect(201);
    expect(ask.body).toMatchObject({
      company: null,
      category: { name: 'Pharmacies' },
      city: { name: 'Vadodara' },
      urgency: 4,
    });
    expect(ask.body).not.toHaveProperty('budget');

    // Matching finds Bhavin's pharmacy connection (by category and city, any company).
    const request = await waitFor(async () => {
      const res = await ctx.http.get('/v1/matches/incoming').set(as(bhavin)).expect(200);
      return res.body.items.find((r: { ask: { id: string } }) => r.ask.id === ask.body.id);
    }, 'match for the category ask');
    expect(request.ask).toMatchObject({ category: { name: 'Pharmacies' }, urgency: 4 });
    expect(JSON.stringify(request)).not.toContain('Kiran Desai');

    const intro = await ctx.http
      .post(`/v1/matches/${request.id}/accept`)
      .set(as(bhavin))
      .expect(200);
    await ctx.http
      .post(`/v1/introductions/${intro.body.id}/outcome`)
      .set(as(asha))
      .send({ outcome: 'BUSINESS_CLOSED', dealValue: 150000 })
      .expect(200);
    await ctx.http
      .post(`/v1/introductions/${intro.body.id}/outcome`)
      .set(as(bhavin))
      .send({ outcome: 'BUSINESS_CLOSED', dealValue: 140000 })
      .expect(200);
  });

  it('shows points and business given and received on every profile', async () => {
    // Accepted (5) + introduction confirmed by both (10) + business closed by both (50).
    // Points are awarded by event handlers, so wait for them.
    const giver = await waitFor(async () => {
      const res = await ctx.http.get(`/v1/people/${bhavin.userId}`).set(as(chirag)).expect(200);
      return res.body.stats.points === 65 ? res : null;
    }, 'points for the closed business');
    expect(giver.body.stats).toEqual({
      points: 65,
      referralsGiven: 1,
      referralsReceived: 0,
      businessGiven: 150000,
      businessGivenCount: 1,
      businessReceived: 0,
      businessReceivedCount: 0,
    });
    expect(giver.body.level).toBe('BRONZE');
    expect(giver.body.achievements).toEqual(['FIRST_INTRO', 'DEAL_MAKER']);
    const receiver = await ctx.http.get(`/v1/people/${asha.userId}`).set(as(chirag)).expect(200);
    expect(receiver.body.stats).toMatchObject({
      points: 0,
      referralsReceived: 1,
      businessReceived: 150000,
      businessReceivedCount: 1,
    });
    const top = await ctx.http.get('/v1/public/leaderboard').expect(200);
    expect(top.body.items[0]).toMatchObject({
      person: { userId: bhavin.userId },
      points: 65,
      level: 'BRONZE',
    });
  });

  it('sends, accepts and removes member connection requests', async () => {
    await ctx.http
      .put('/v1/profile/social-links')
      .set(as(chirag))
      .send({
        links: [
          {
            platform: 'WHATSAPP_BUSINESS',
            url: 'https://wa.me/919800000000',
            visibility: 'AFTER_CONNECT',
          },
        ],
      })
      .expect(200);
    const stranger = await ctx.http.get(`/v1/people/${chirag.userId}`).set(as(asha)).expect(200);
    expect(stranger.body).toMatchObject({
      connected: false,
      memberConnection: null,
      socialLinks: [],
    });

    const sent = await ctx.http
      .post(`/v1/people/${chirag.userId}/connect`)
      .set(as(asha))
      .send({ message: 'We met at BNI.' })
      .expect(201);
    expect(sent.body).toMatchObject({ status: 'PENDING', direction: 'SENT' });
    const twice = await ctx.http
      .post(`/v1/people/${chirag.userId}/connect`)
      .set(as(asha))
      .send({})
      .expect(409);
    expect(twice.body.code).toBe('REQUEST_PENDING');
    await ctx.http.post(`/v1/people/${asha.userId}/connect`).set(as(asha)).send({}).expect(400);

    const inbox = await ctx.http.get('/v1/member-connections').set(as(chirag)).expect(200);
    expect(inbox.body.items).toEqual([
      expect.objectContaining({
        id: sent.body.id,
        direction: 'RECEIVED',
        message: 'We met at BNI.',
        other: expect.objectContaining({ name: 'Asha Shah' }),
      }),
    ]);
    await waitFor(async () => {
      const res = await ctx.db.notification.findFirst({
        where: { userId: chirag.userId, type: 'profiles.connection_request' },
      });
      return res;
    }, 'connection request notification');

    // Only the addressee can accept.
    await ctx.http.post(`/v1/member-connections/${sent.body.id}/accept`).set(as(asha)).expect(404);
    await ctx.http
      .post(`/v1/member-connections/${sent.body.id}/accept`)
      .set(as(chirag))
      .expect(200);

    const connected = await ctx.http.get(`/v1/people/${chirag.userId}`).set(as(asha)).expect(200);
    expect(connected.body).toMatchObject({
      connected: true,
      memberConnection: { status: 'ACCEPTED', direction: 'SENT' },
    });
    expect(connected.body.socialLinks).toHaveLength(1);

    await ctx.http.delete(`/v1/member-connections/${sent.body.id}`).set(as(chirag)).expect(204);
    const removed = await ctx.http.get(`/v1/people/${chirag.userId}`).set(as(asha)).expect(200);
    expect(removed.body).toMatchObject({ connected: false, memberConnection: null });
  });

  it('declined requests can be sent again; a request back accepts', async () => {
    const first = await ctx.http
      .post(`/v1/people/${bhavin.userId}/connect`)
      .set(as(chirag))
      .send({})
      .expect(201);
    await ctx.http
      .post(`/v1/member-connections/${first.body.id}/decline`)
      .set(as(bhavin))
      .expect(200);
    const view = await ctx.http.get(`/v1/people/${bhavin.userId}`).set(as(chirag)).expect(200);
    expect(view.body.memberConnection).toBeNull();

    await ctx.http.post(`/v1/people/${bhavin.userId}/connect`).set(as(chirag)).send({}).expect(201);
    const back = await ctx.http
      .post(`/v1/people/${chirag.userId}/connect`)
      .set(as(bhavin))
      .send({})
      .expect(201);
    expect(back.body).toMatchObject({ status: 'ACCEPTED', direction: 'RECEIVED' });
  });
});
