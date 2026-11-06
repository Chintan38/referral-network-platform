import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MasterDataService } from '../../src/modules/masterdata/masterdata.service.js';
import { createTestApp, type SignedIn, type TestContext } from '../helpers/test-app.js';

describe('Master data', () => {
  let ctx: TestContext;
  let root: SignedIn;
  let member: SignedIn;
  let lntId: string;

  const as = (user: SignedIn) => ({ authorization: `Bearer ${user.accessToken}` });
  const search = async (q: string) =>
    (await ctx.http.get('/v1/master/companies').query({ q }).set(as(member)).expect(200)).body
      .items as Array<{ id: string; name: string; matchedAlias: string; score: number }>;

  beforeAll(async () => {
    ctx = await createTestApp();
    root = await ctx.signInAsSuperAdmin('root@example.com');
    member = await ctx.signIn('member@example.com');
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('seeds reference data once and serves it as lookups', async () => {
    const service = ctx.app.get(MasterDataService);
    const first = await service.seedReferenceData();
    expect(first.seniorityLevels).toBeGreaterThan(5);
    expect(first.businessGroups).toBeGreaterThan(0);
    const again = await service.seedReferenceData();
    expect(Object.values(again).every((count) => count === 0)).toBe(true);

    const res = await ctx.http.get('/v1/master/lookups').set(as(member)).expect(200);
    const ranks = res.body.seniorityLevels.map((l: { rank: number }) => l.rank);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(res.body.departments.map((d: { name: string }) => d.name)).toContain(
      'Purchase and Procurement',
    );
    expect(res.body.cities[0]).toMatchObject({ country: 'IN' });

    const groups = await ctx.http.get('/v1/master/groups').set(as(member)).expect(200);
    expect(groups.body.items.map((g: { slug: string }) => g.slug)).toContain('bni');

    // Public: the Magic Ask box on the home page uses these lists before sign-in.
    await ctx.http.get('/v1/master/lookups').expect(200);
  });

  it('lets only master data managers add companies, and audits it', async () => {
    const body = { name: 'Larsen & Toubro Limited', aliases: ['L&T', 'LnT', 'L & T'] };
    await ctx.http.post('/v1/admin/master/companies').set(as(member)).send(body).expect(403);

    const res = await ctx.http
      .post('/v1/admin/master/companies')
      .set(as(root))
      .send(body)
      .expect(201);
    lntId = res.body.id;
    expect(res.body.slug).toBe('larsen-and-toubro');
    // "L & T" normalizes like "L&T" and is stored once.
    expect(res.body.aliases.map((a: { alias: string }) => a.alias)).toEqual([
      'Larsen & Toubro Limited',
      'L&T',
      'LnT',
    ]);

    const audit = await ctx.db.auditLog.findFirstOrThrow({
      where: { action: 'masterdata.company_created', entityId: lntId },
    });
    expect(audit.actorUserId).toBe(root.userId);

    await ctx.http
      .post('/v1/admin/master/companies')
      .set(as(root))
      .send({ name: 'Tata Consultancy Services', aliases: ['TCS'] })
      .expect(201);
  });

  it('rejects spellings that already belong to a company', async () => {
    const res = await ctx.http
      .post('/v1/admin/master/companies')
      .set(as(root))
      .send({ name: 'Larsen and Toubro Pvt. Ltd.' })
      .expect(409);
    expect(res.body).toMatchObject({ code: 'ALIAS_TAKEN', details: { companyId: lntId } });

    const alias = await ctx.http
      .post(`/v1/admin/master/companies/${lntId}/aliases`)
      .set(as(root))
      .send({ alias: 'l and t' })
      .expect(409);
    expect(alias.body.code).toBe('ALIAS_TAKEN');
  });

  it('finds companies by any alias, with typos and partial input', async () => {
    expect((await search('L and T'))[0]).toMatchObject({ id: lntId, matchedAlias: 'L&T' });
    expect((await search('larsen tubro'))[0]?.id).toBe(lntId);
    expect((await search('lars'))[0]?.id).toBe(lntId);
    expect((await search('tcs'))[0]?.name).toBe('Tata Consultancy Services');
    expect(await search('infosys')).toEqual([]);

    const added = await ctx.http
      .post(`/v1/admin/master/companies/${lntId}/aliases`)
      .set(as(root))
      .send({ alias: 'Larsen Toubro Group' })
      .expect(201);
    expect(added.body.aliases).toHaveLength(4);

    await ctx.http.get('/v1/master/companies').query({ q: 'x' }).set(as(member)).expect(400);
  });

  it('lets members add a missing company, returning the existing one for known spellings', async () => {
    const known = await ctx.http
      .post('/v1/master/companies')
      .set(as(member))
      .send({ name: 'L and T' })
      .expect(201);
    expect(known.body).toMatchObject({ id: lntId, created: false });
    const added = await ctx.http
      .post('/v1/master/companies')
      .set(as(member))
      .send({ name: 'Shah Engineering Works' })
      .expect(201);
    expect(added.body).toMatchObject({
      name: 'Shah Engineering Works',
      isVerified: false,
      created: true,
    });
    await ctx.http.post('/v1/master/companies').send({ name: 'Guest Co' }).expect(401);
  });

  it('hides merged companies from search', async () => {
    const duplicate = await ctx.http
      .post('/v1/admin/master/companies')
      .set(as(root))
      .send({ name: 'Larsen Toubro Engineering Services' })
      .expect(201);
    expect((await search('larsen toubro engineering')).map((c) => c.id)).toContain(
      duplicate.body.id,
    );

    await ctx.db.company.update({
      where: { id: duplicate.body.id },
      data: { mergedIntoId: lntId },
    });
    expect((await search('larsen toubro engineering')).map((c) => c.id)).not.toContain(
      duplicate.body.id,
    );
  });

  it('enforces one membership per chapter and one primary company per user', async () => {
    const group = await ctx.db.businessGroup.findFirstOrThrow({ where: { slug: 'bni' } });
    const city = await ctx.db.city.findFirstOrThrow({ where: { name: 'Vadodara' } });
    const groupCity = await ctx.db.groupCity.create({
      data: { groupId: group.id, cityId: city.id },
    });
    const chapter = await ctx.db.groupChapter.create({
      data: { groupCityId: groupCity.id, name: 'Sayaji' },
    });

    const membership = { userId: member.userId, groupId: group.id };
    await ctx.db.membership.create({ data: { ...membership, chapterId: chapter.id } });
    await expect(
      ctx.db.membership.create({ data: { ...membership, chapterId: chapter.id } }),
    ).rejects.toThrow();
    await ctx.db.membership.create({ data: membership });
    await expect(ctx.db.membership.create({ data: membership })).rejects.toThrow();
    const rotary = await ctx.db.businessGroup.findFirstOrThrow({
      where: { slug: 'rotary-international' },
    });
    await expect(
      ctx.db.membership.create({
        data: { userId: member.userId, groupId: rotary.id, joinYear: 1800 },
      }),
    ).rejects.toThrow(/join_year_check/);

    const tcs = await ctx.db.company.findFirstOrThrow({
      where: { slug: 'tata-consultancy-services' },
    });
    await ctx.db.userCompany.create({
      data: { userId: member.userId, companyId: lntId, isPrimary: true },
    });
    await expect(
      ctx.db.userCompany.create({
        data: { userId: member.userId, companyId: tcs.id, isPrimary: true },
      }),
    ).rejects.toThrow();
    await ctx.db.userCompany.create({ data: { userId: member.userId, companyId: tcs.id } });

    const groups = await ctx.http.get('/v1/master/groups').set(as(member)).expect(200);
    const bni = groups.body.items.find((g: { slug: string }) => g.slug === 'bni');
    expect(bni.cities).toEqual([
      expect.objectContaining({
        city: expect.objectContaining({ name: 'Vadodara' }),
        chapters: [expect.objectContaining({ name: 'Sayaji' })],
      }),
    ]);
  });
  it('seeds starter companies once without duplicating existing ones', async () => {
    const service = ctx.app.get(MasterDataService);
    expect(await service.seedStarterCompanies()).toBeGreaterThan(15);
    expect(await service.seedStarterCompanies()).toBe(0);
    expect((await search('HUL'))[0]).toMatchObject({
      name: 'Hindustan Unilever',
      matchedAlias: 'HUL',
    });
    // L&T was added by an admin earlier; the starter list does not add it again.
    expect(await ctx.db.company.count({ where: { name: { startsWith: 'Larsen' } } })).toBe(2);
    expect((await search('L&T'))[0]?.id).toBe(lntId);
  });
});
