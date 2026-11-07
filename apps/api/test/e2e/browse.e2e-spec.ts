import type { BrowseItem, MasterLookups } from '@rnp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MasterDataService } from '../../src/modules/masterdata/masterdata.service.js';
import { createTestApp, waitFor, type SignedIn, type TestContext } from '../helpers/test-app.js';

describe('Browse: members and opt-in listed contacts', () => {
  let ctx: TestContext;
  let root: SignedIn;
  let hari: SignedIn; // member who knows Kiran
  let visitor: SignedIn; // joins after finding Kiran in Browse
  let other: SignedIn; // also knows someone at L&T; must not be asked
  let lookups: MasterLookups;
  let lntId: string;
  let kiranId: string;
  let unnamedId: string;

  const as = (user: SignedIn) => ({ authorization: `Bearer ${user.accessToken}` });
  const category = (name: string) => lookups.businessCategories.find((c) => c.name === name)!.id;
  const browse = async (query: Record<string, string>) =>
    (await ctx.http.get('/v1/public/browse').query(query).expect(200)).body.items as BrowseItem[];

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.app.get(MasterDataService).seedReferenceData();
    root = await ctx.signInAsSuperAdmin('root@example.com');
    [hari, visitor, other] = await Promise.all(
      ['hari', 'visitor', 'other'].map((name) => ctx.signIn(`${name}@example.com`)),
    );
    await ctx.http
      .patch('/v1/me/profile')
      .set(as(hari))
      .send({ fullName: 'Hari Shah' })
      .expect(200);
    await ctx.http
      .patch('/v1/me/profile')
      .set(as(visitor))
      .send({ fullName: 'Vina Visitor' })
      .expect(200);
    lookups = (await ctx.http.get('/v1/master/lookups').expect(200)).body;
    lntId = (
      await ctx.http
        .post('/v1/admin/master/companies')
        .set(as(root))
        .send({ name: 'Larsen & Toubro', aliases: ['L&T'] })
        .expect(201)
    ).body.id;
    await ctx.http
      .post('/v1/me/companies')
      .set(as(hari))
      .send({ name: 'Shah Medical Supplies' })
      .expect(201);
    await ctx.http
      .put('/v1/me/categories')
      .set(as(hari))
      .send({ categoryIds: [category('Pharmacies')] })
      .expect(200);
    await ctx.settings.update({ 'network.min_connections_to_ask': 0 }, null);

    kiranId = (
      await ctx.http
        .post('/v1/connections')
        .set(as(hari))
        .send({
          companyId: lntId,
          categoryId: category('Pharmacies'),
          contactName: 'Kiran Desai',
          contactPhone: '+919812345678',
          contactConsent: true,
          designation: 'Store Manager',
          notes: 'Private note about Kiran',
        })
        .expect(201)
    ).body.id;
    unnamedId = (
      await ctx.http.post('/v1/connections').set(as(hari)).send({ companyId: lntId }).expect(201)
    ).body.id;
    await ctx.http.post('/v1/connections').set(as(other)).send({ companyId: lntId }).expect(201);
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('shows members with name, company and categories only', async () => {
    const items = await browse({ q: 'hari' });
    expect(items).toEqual([
      {
        kind: 'MEMBER',
        userId: hari.userId,
        name: 'Hari Shah',
        companyName: 'Shah Medical Supplies',
        categories: ['Pharmacies'],
      },
    ]);
    // A search text or a category is required.
    expect(await browse({})).toEqual([]);
    expect(await browse({ q: 'h' })).toEqual([]);
  });

  it('keeps connections private until their owner lists them with consent', async () => {
    expect(await browse({ q: 'kiran' })).toEqual([]);
    expect(await browse({ q: 'larsen' })).toEqual([]);

    const noConsent = await ctx.http
      .patch(`/v1/connections/${kiranId}`)
      .set(as(hari))
      .send({ listInBrowse: true })
      .expect(400);
    expect(noConsent.body.code).toBe('LISTING_CONSENT_REQUIRED');
    const noName = await ctx.http
      .patch(`/v1/connections/${unnamedId}`)
      .set(as(hari))
      .send({ listInBrowse: true, listingConsent: true })
      .expect(400);
    expect(noName.body.code).toBe('LISTING_NAME_REQUIRED');

    const listed = await ctx.http
      .patch(`/v1/connections/${kiranId}`)
      .set(as(hari))
      .send({ listInBrowse: true, listingConsent: true })
      .expect(200);
    expect(listed.body.listedInBrowse).toBe(true);
  });

  it('shows listed contacts with the member who knows them, and nothing else', async () => {
    const expected = {
      kind: 'CONTACT',
      id: kiranId,
      name: 'Kiran Desai',
      companyName: 'Larsen & Toubro',
      category: 'Pharmacies',
      via: { userId: hari.userId, name: 'Hari Shah' },
    };
    expect(await browse({ q: 'kiran' })).toEqual([expected]);
    expect(await browse({ q: 'L&T' })).toEqual([expected]);
    const byCategory = await browse({ categoryId: category('Pharmacies') });
    expect(byCategory.map((i) => i.kind)).toEqual(['MEMBER', 'CONTACT']);

    const raw = JSON.stringify(
      (await ctx.http.get('/v1/public/browse').query({ q: 'kiran' }).expect(200)).body,
    );
    for (const secret of ['9812345678', 'Private note', 'Store Manager']) {
      expect(raw).not.toContain(secret);
    }
  });

  it('lets a signed-in visitor ask the member for the introduction directly', async () => {
    await ctx.http.get(`/v1/browse/contacts/${kiranId}`).expect(401);
    const contact = await ctx.http
      .get(`/v1/browse/contacts/${kiranId}`)
      .set(as(visitor))
      .expect(200);
    expect(contact.body).toMatchObject({
      name: 'Kiran Desai',
      via: { userId: hari.userId, name: 'Hari Shah' },
    });

    const ask = await ctx.http
      .post(`/v1/browse/contacts/${kiranId}/request`)
      .set(as(visitor))
      .send({ purpose: 'We supply medical shelving and would like to meet Kiran.' })
      .expect(201);
    expect(ask.body).toMatchObject({
      company: { name: 'Larsen & Toubro' },
      category: { name: 'Pharmacies' },
      status: 'MATCHED',
      matches: { total: 1, pending: 1 },
    });
    const request = await waitFor(async () => {
      const res = await ctx.http.get('/v1/matches/incoming').set(as(hari)).expect(200);
      return res.body.items.find((m: { ask: { id: string } }) => m.ask.id === ask.body.id);
    }, 'request to Hari');
    expect(request.connection.id).toBe(kiranId);

    // Only Hari is asked, although another member also knows someone at L&T.
    await new Promise((resolve) => setTimeout(resolve, 500));
    const others = await ctx.http.get('/v1/matches/incoming').set(as(other)).expect(200);
    expect(others.body.items).toEqual([]);

    const again = await ctx.http
      .post(`/v1/browse/contacts/${kiranId}/request`)
      .set(as(visitor))
      .send({ purpose: 'Asking a second time for the same.' })
      .expect(409);
    expect(again.body.code).toBe('REQUEST_PENDING');
    await ctx.http
      .post(`/v1/browse/contacts/${kiranId}/request`)
      .set(as(hari))
      .send({ purpose: 'Asking for my own contact.' })
      .expect(400);

    // Hari accepts: the usual chat opens.
    await ctx.http.post(`/v1/matches/${request.id}/accept`).set(as(hari)).expect(200);
  });

  it('removes the listing when the connection becomes private or the name is removed', async () => {
    const privateNow = await ctx.http
      .patch(`/v1/connections/${kiranId}`)
      .set(as(hari))
      .send({ visibility: 'PRIVATE' })
      .expect(200);
    expect(privateNow.body.listedInBrowse).toBe(false);
    expect(await browse({ q: 'kiran' })).toEqual([]);
    await ctx.http.get(`/v1/browse/contacts/${kiranId}`).set(as(visitor)).expect(404);

    // Listing again needs a fresh consent; removing the name ends it.
    await ctx.http
      .patch(`/v1/connections/${kiranId}`)
      .set(as(hari))
      .send({ visibility: 'MATCHING', listInBrowse: true, listingConsent: true })
      .expect(200);
    expect(await browse({ q: 'kiran' })).toHaveLength(1);
    const unnamed = await ctx.http
      .patch(`/v1/connections/${kiranId}`)
      .set(as(hari))
      .send({ contactName: null })
      .expect(200);
    expect(unnamed.body.listedInBrowse).toBe(false);
    expect(await browse({ q: 'kiran' })).toEqual([]);
  });
});
