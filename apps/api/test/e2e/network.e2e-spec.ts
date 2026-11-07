import type { MasterLookups } from '@rnp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MasterDataService } from '../../src/modules/masterdata/masterdata.service.js';
import { NetworkHandlers } from '../../src/modules/network/network.handlers.js';
import { createTestApp, waitFor, type SignedIn, type TestContext } from '../helpers/test-app.js';

/**
 * Contact details stored in a Give. Only the owner gets the name back; no other response may
 * contain it, and no response at all may contain the phone.
 */
const SECRET_NAME = 'Ramesh Secretname';
const SECRET_PHONE = '+919812345678';

describe('Network: connections, asks, matching, introductions and privacy', () => {
  let ctx: TestContext;
  let root: SignedIn;
  let asker: SignedIn;
  let h1: SignedIn; // Purchase, Manager at L&T, close relationship: best match
  let h2: SignedIn; // Purchase, Executive at L&T: below the requested level
  let h3: SignedIn; // Sales, Director at L&T: wrong department
  let h4: SignedIn; // Purchase, CXO at a company later merged into L&T
  let h5: SignedIn; // Purchase, Manager at L&T but PRIVATE: never matched
  let lookups: MasterLookups;
  let lntId: string;
  let tcsId: string;
  let infosysId: string;
  let askId: string;
  let introId: string;
  /** Every response body is collected here and checked for contact details at the end. */
  const responses: string[] = [];
  /** Responses to the owner of the connection about their own connections. */
  const ownerResponses: string[] = [];

  const as = (user: SignedIn) => ({ authorization: `Bearer ${user.accessToken}` });
  const dept = (name: string) => lookups.departments.find((d) => d.name === name)!.id;
  const level = (name: string) => lookups.seniorityLevels.find((l) => l.name === name)!.id;
  const record = <T extends { body: unknown }>(
    res: T,
    audience: 'owner' | 'others' = 'others',
  ): T => {
    (audience === 'owner' ? ownerResponses : responses).push(JSON.stringify(res.body));
    return res;
  };

  async function connect(user: SignedIn, body: Record<string, unknown>): Promise<string> {
    const res = record(
      await ctx.http.post('/v1/connections').set(as(user)).send(body).expect(201),
      'owner',
    );
    return res.body.id;
  }

  async function incoming(user: SignedIn, status?: string) {
    const res = record(
      await ctx.http
        .get('/v1/matches/incoming')
        .query(status ? { status } : {})
        .set(as(user))
        .expect(200),
    );
    return res.body.items as Array<{ id: string; status: string; ask: { id: string } }>;
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.app.get(MasterDataService).seedReferenceData();
    root = await ctx.signInAsSuperAdmin('root@example.com');
    [asker, h1, h2, h3, h4, h5] = await Promise.all(
      ['asker', 'h1', 'h2', 'h3', 'h4', 'h5'].map((name) => ctx.signIn(`${name}@example.com`)),
    );
    for (const [user, fullName] of [
      [asker, 'Asha Asker'],
      [h1, 'Hari One'],
      [h2, 'Hema Two'],
    ] as const) {
      await ctx.http.patch('/v1/me/profile').set(as(user)).send({ fullName }).expect(200);
    }
    lookups = (await ctx.http.get('/v1/master/lookups').expect(200)).body;
    const company = async (name: string, aliases: string[] = []) =>
      (
        await ctx.http
          .post('/v1/admin/master/companies')
          .set(as(root))
          .send({ name, aliases })
          .expect(201)
      ).body.id as string;
    lntId = await company('Larsen & Toubro', ['L&T']);
    tcsId = await company('Tata Consultancy Services', ['TCS']);
    infosysId = await company('Infosys');
    const ltEngineering = await company('LT Engineering Services');

    const purchase = dept('Purchase and Procurement');
    await connect(h1, {
      companyId: lntId,
      departmentId: purchase,
      seniorityLevelId: level('Manager'),
      relationshipStrength: 5,
      yearsKnown: 8,
      notes: 'Met at the 2023 trade fair',
      contactName: SECRET_NAME,
      contactPhone: SECRET_PHONE,
      contactConsent: true,
    });
    await connect(h2, {
      companyId: lntId,
      departmentId: purchase,
      seniorityLevelId: level('Executive'),
    });
    await connect(h3, {
      companyId: lntId,
      departmentId: dept('Sales'),
      seniorityLevelId: level('Director or Vice President'),
    });
    await connect(h4, {
      companyId: ltEngineering,
      departmentId: purchase,
      seniorityLevelId: level('CXO'),
    });
    await connect(h5, {
      companyId: lntId,
      departmentId: purchase,
      seniorityLevelId: level('Manager'),
      visibility: 'PRIVATE',
    });
    // An admin merges the duplicate company after h4 added the connection.
    await ctx.db.company.update({ where: { id: ltEngineering }, data: { mergedIntoId: lntId } });
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('requires consent to store contact details and shows the name to the owner only', async () => {
    const res = await ctx.http
      .post('/v1/connections')
      .set(as(h2))
      .send({
        companyId: tcsId,
        departmentId: dept('Sales'),
        seniorityLevelId: level('Manager'),
        contactName: 'No Consent',
      })
      .expect(400);
    expect(res.body.code).toBe('CONSENT_REQUIRED');

    const list = record(await ctx.http.get('/v1/connections').set(as(h1)).expect(200), 'owner');
    expect(list.body.items[0]).toMatchObject({
      contactName: SECRET_NAME,
      company: { id: lntId, name: 'Larsen & Toubro' },
      department: { name: 'Purchase and Procurement' },
      seniorityLevel: { name: 'Manager' },
      hasContactName: true,
      hasContactPhone: true,
      notes: 'Met at the 2023 trade fair',
    });
    expect(list.body.items[0].consentRecordedAt).toBeTruthy();

    const stored = await ctx.db.connection.findFirstOrThrow({ where: { ownerId: h1.userId } });
    expect(stored.contactNameEnc).toMatch(/^v1:/);
    expect(stored.contactNameEnc).not.toContain('Ramesh');
    expect(stored.contactPhoneEnc).not.toContain('9812345678');
  });

  it('enforces give-to-get before an ask can be posted', async () => {
    const ask = {
      companyId: lntId,
      departmentId: dept('Purchase and Procurement'),
      minSeniorityLevelId: level('Manager'),
      purpose: 'We make industrial valves and want to be an approved vendor.',
      visibility: 'PUBLIC',
    };
    const blocked = await ctx.http.post('/v1/asks').set(as(asker)).send(ask).expect(403);
    expect(blocked.body).toMatchObject({
      code: 'GIVE_TO_GET',
      details: { required: 3, current: 0 },
    });

    for (const name of ['Sales', 'Marketing', 'Quality']) {
      await connect(asker, {
        companyId: infosysId,
        departmentId: dept(name),
        seniorityLevelId: level('Manager'),
      });
    }
    const summary = record(await ctx.http.get('/v1/network/summary').set(as(asker)).expect(200));
    expect(summary.body).toMatchObject({ connections: 3, minConnectionsToAsk: 3, canAsk: true });

    const created = record(await ctx.http.post('/v1/asks').set(as(asker)).send(ask).expect(201));
    askId = created.body.id;
    expect(created.body).toMatchObject({ status: 'OPEN', visibility: 'PUBLIC', source: 'DIRECT' });
  });

  it('matches only holders at the company (or merged duplicates), department and level', async () => {
    await waitFor(
      async () => (await incoming(h1)).length === 1 && (await incoming(h4)).length === 1,
      'matches',
    );
    expect(await incoming(h2)).toEqual([]);
    expect(await incoming(h3)).toEqual([]);
    expect(await incoming(h5)).toEqual([]);
    expect(await incoming(asker)).toEqual([]);

    const matches = await ctx.db.askMatch.findMany({
      where: { askId },
      orderBy: { score: 'desc' },
    });
    expect(matches.map((m) => m.holderId)).toEqual([h1.userId, h4.userId]);

    const detail = record(await ctx.http.get(`/v1/asks/${askId}`).set(as(asker)).expect(200));
    expect(detail.body).toMatchObject({ status: 'MATCHED', matches: { pending: 2, total: 2 } });
    expect(detail.body.introductions).toEqual([]);
    // Before anyone accepts, the asker cannot tell who was asked.
    const raw = JSON.stringify(detail.body);
    expect(raw).not.toContain(h1.userId);
    expect(raw).not.toContain(h4.userId);

    const request = (await incoming(h1))[0]!;
    const full = record(await ctx.http.get('/v1/matches/incoming').set(as(h1)).expect(200));
    expect(full.body.items[0]).toMatchObject({
      status: 'PENDING',
      asker: { userId: asker.userId, name: 'Asha Asker' },
      ask: { id: askId, company: { name: 'Larsen & Toubro' }, seniorityLevel: { name: 'Manager' } },
      connection: { company: { id: lntId } },
    });
    expect(request.ask.id).toBe(askId);
  });

  it('opens a chat when a holder accepts; declines stay anonymous', async () => {
    const [h1Request] = await incoming(h1, 'PENDING');
    const [h4Request] = await incoming(h4, 'PENDING');

    const accepted = record(
      await ctx.http.post(`/v1/matches/${h1Request!.id}/accept`).set(as(h1)).expect(200),
    );
    introId = accepted.body.id;
    expect(accepted.body).toMatchObject({
      role: 'HOLDER',
      status: 'ACTIVE',
      other: { name: 'Asha Asker' },
    });
    await ctx.http.post(`/v1/matches/${h1Request!.id}/accept`).set(as(h1)).expect(409);
    await ctx.http.post(`/v1/matches/${h4Request!.id}/accept`).set(as(h1)).expect(404);

    await ctx.http
      .post(`/v1/matches/${h4Request!.id}/decline`)
      .set(as(h4))
      .send({ reason: 'Not close enough' })
      .expect(204);

    const detail = record(await ctx.http.get(`/v1/asks/${askId}`).set(as(asker)).expect(200));
    expect(detail.body.matches).toMatchObject({ pending: 0, accepted: 1, declined: 1 });
    expect(detail.body.introductions).toHaveLength(1);
    expect(detail.body.introductions[0]).toMatchObject({
      id: introId,
      role: 'ASKER',
      other: { userId: h1.userId, name: 'Hari One' },
    });
    expect(JSON.stringify(detail.body)).not.toContain(h4.userId);
    expect(JSON.stringify(detail.body)).not.toContain('Not close enough');

    const notification = await waitFor(
      () =>
        ctx.db.notification.findFirst({
          where: { userId: asker.userId, type: 'network.intro_accepted' },
        }),
      'accepted notification',
    );
    expect(notification.title).toBe('Hari One accepted your ask');
  });

  it('lets only the two participants chat', async () => {
    record(
      await ctx.http
        .post(`/v1/introductions/${introId}/messages`)
        .set(as(asker))
        .send({ body: 'Thank you for helping!' })
        .expect(201),
    );
    const list = record(await ctx.http.get('/v1/introductions').set(as(h1)).expect(200));
    expect(list.body.items[0]).toMatchObject({
      id: introId,
      unreadCount: 1,
      lastMessage: { body: 'Thank you for helping!', mine: false },
    });
    const messages = record(
      await ctx.http.get(`/v1/introductions/${introId}/messages`).set(as(h1)).expect(200),
    );
    expect(messages.body.items).toEqual([
      expect.objectContaining({ body: 'Thank you for helping!', mine: false }),
    ]);
    await ctx.http.post(`/v1/introductions/${introId}/read`).set(as(h1)).expect(200);
    const after = record(
      await ctx.http.get(`/v1/introductions/${introId}`).set(as(h1)).expect(200),
    );
    expect(after.body.unreadCount).toBe(0);

    await ctx.http.get(`/v1/introductions/${introId}`).set(as(h2)).expect(404);
    await ctx.http
      .post(`/v1/introductions/${introId}/messages`)
      .set(as(h2))
      .send({ body: 'Let me in' })
      .expect(404);
  });

  it('records both outcomes, then closes the chat and the ask', async () => {
    const asked = record(
      await ctx.http
        .post(`/v1/introductions/${introId}/outcome`)
        .set(as(asker))
        .send({ outcome: 'BUSINESS_CLOSED', dealValue: 50000, feedback: 'Great introduction' })
        .expect(200),
    );
    expect(asked.body).toMatchObject({
      status: 'ACTIVE',
      myOutcome: { outcome: 'BUSINESS_CLOSED', dealValue: 50000 },
      otherOutcome: null,
    });
    await ctx.http
      .post(`/v1/introductions/${introId}/outcome`)
      .set(as(asker))
      .send({ outcome: 'NO_RESULT' })
      .expect(409);
    const held = record(
      await ctx.http
        .post(`/v1/introductions/${introId}/outcome`)
        .set(as(h1))
        .send({ outcome: 'INTRO_DONE' })
        .expect(200),
    );
    expect(held.body).toMatchObject({
      status: 'CLOSED',
      otherOutcome: { outcome: 'BUSINESS_CLOSED' },
    });
    const ask = record(await ctx.http.get(`/v1/asks/${askId}`).set(as(asker)).expect(200));
    expect(ask.body.status).toBe('CLOSED');
    await ctx.http
      .post(`/v1/introductions/${introId}/messages`)
      .set(as(asker))
      .send({ body: 'One more thing' })
      .expect(409);
  });

  it('matches a waiting ask when a new connection is added, and expires old asks', async () => {
    const second = record(
      await ctx.http
        .post('/v1/asks')
        .set(as(asker))
        .send({ companyId: tcsId, purpose: 'Looking to pitch our HR software to TCS.' })
        .expect(201),
    );
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(await ctx.db.askMatch.count({ where: { askId: second.body.id } })).toBe(0);

    await connect(h2, {
      companyId: tcsId,
      departmentId: dept('Sales'),
      seniorityLevelId: level('Executive'),
    });
    await waitFor(
      async () => (await incoming(h2)).some((r) => r.ask.id === second.body.id),
      'match for the new connection',
    );

    await ctx.db.ask.update({
      where: { id: second.body.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const result = await ctx.app.get(NetworkHandlers).expire();
    expect(result.asks).toBe(1);
    const expired = record(
      await ctx.http.get(`/v1/asks/${second.body.id}`).set(as(asker)).expect(200),
    );
    expect(expired.body).toMatchObject({ status: 'EXPIRED', matches: { pending: 0, expired: 1 } });
    expect((await incoming(h2))[0]!.status).toBe('EXPIRED');
  });

  it('shows public asks to guests without the asker', async () => {
    const third = record(
      await ctx.http
        .post('/v1/asks')
        .set(as(asker))
        .send({
          companyId: infosysId,
          purpose: 'Seeking a meeting with the Infosys facilities team.',
          visibility: 'PUBLIC',
        })
        .expect(201),
    );
    await ctx.http
      .post('/v1/asks')
      .set(as(asker))
      .send({ companyId: infosysId, purpose: 'A private ask that must not be listed.' })
      .expect(201);

    const guest = record(await ctx.http.get('/v1/public/asks').query({ q: 'infosys' }).expect(200));
    expect(guest.body.items.map((a: { id: string }) => a.id)).toEqual([third.body.id]);
    expect(guest.body.items[0].asker).toBeNull();
    expect(JSON.stringify(guest.body)).not.toContain(asker.userId);

    const member = record(
      await ctx.http.get('/v1/public/asks').query({ q: 'facilities' }).set(as(h2)).expect(200),
    );
    expect(member.body.items[0].asker).toMatchObject({ userId: asker.userId, name: 'Asha Asker' });
  });

  it('answers the Magic Ask box with counts only and creates the ask after sign-in', async () => {
    const guest = record(
      await ctx.http
        .post('/v1/public/magic-ask')
        .send({ query: 'Purchase manager or above at L&T' })
        .expect(200),
    );
    expect(guest.body).toMatchObject({
      parsed: {
        company: { id: lntId },
        department: { name: 'Purchase and Procurement' },
        seniorityLevel: { name: 'Manager' },
      },
      matchCount: 2,
    });
    expect(guest.body.strength).not.toBe('none');
    expect(Object.keys(guest.body).sort()).toEqual(
      ['claimExpiresAt', 'claimToken', 'matchCount', 'parsed', 'query', 'strength'].sort(),
    );
    const raw = JSON.stringify(guest.body);
    for (const holder of [h1, h4]) expect(raw).not.toContain(holder.userId);

    const unknown = record(
      await ctx.http
        .post('/v1/public/magic-ask')
        .send({ query: 'Purchase head at Qwxzy Plonk' })
        .expect(200),
    );
    expect(unknown.body).toMatchObject({
      parsed: null,
      matchCount: 0,
      strength: 'none',
      claimToken: null,
    });

    const newbie = await ctx.signIn('newbie@example.com');
    const claim = record(
      await ctx.http
        .post('/v1/magic-ask/claim')
        .set(as(newbie))
        .send({ token: guest.body.claimToken })
        .expect(200),
    );
    expect(claim.body).toMatchObject({
      status: 'NEEDS_CONNECTIONS',
      ask: null,
      required: 3,
      current: 0,
    });
    await ctx.http
      .post('/v1/magic-ask/claim')
      .set(as(h2))
      .send({ token: guest.body.claimToken })
      .expect(404);

    for (const name of ['Sales', 'Marketing', 'Quality']) {
      await connect(newbie, {
        companyId: tcsId,
        departmentId: dept(name),
        seniorityLevelId: level('Manager'),
      });
    }
    const created = await waitFor(async () => {
      const res = await ctx.http.get('/v1/asks').set(as(newbie)).expect(200);
      return res.body.items.find((a: { source: string }) => a.source === 'MAGIC_ASK');
    }, 'ask created from the Magic Ask search');
    expect(created).toMatchObject({ company: { id: lntId }, visibility: 'NETWORK' });

    const again = record(
      await ctx.http
        .post('/v1/magic-ask/claim')
        .set(as(newbie))
        .send({ token: guest.body.claimToken })
        .expect(200),
    );
    expect(again.body).toMatchObject({ status: 'CREATED', ask: { id: created.id } });
    expect(await ctx.db.ask.count({ where: { askerId: newbie.userId, source: 'MAGIC_ASK' } })).toBe(
      1,
    );
    await ctx.http
      .post('/v1/magic-ask/claim')
      .set(as(newbie))
      .send({ token: 'x'.repeat(43) })
      .expect(404);
  });

  it('ranks members by points and respects the leaderboard opt-out', async () => {
    // h1 accepted (5) and both sides confirmed the introduction (10). Points are awarded by
    // event handlers, so wait for them.
    const top = await waitFor(async () => {
      const res = record(await ctx.http.get('/v1/public/leaderboard').expect(200));
      return res.body.items[0]?.points === 15 ? res : null;
    }, 'points for the confirmed introduction');
    expect(top.body.items[0]).toMatchObject({
      rank: 1,
      person: { userId: h1.userId, name: 'Hari One' },
      points: 15,
      level: 'BRONZE',
    });
    await ctx.http
      .patch('/v1/me/profile')
      .set(as(h1))
      .send({ leaderboardOptOut: true })
      .expect(200);
    const hidden = record(
      await ctx.http.get('/v1/public/leaderboard').query({ period: 'month' }).expect(200),
    );
    expect(
      hidden.body.items.map((e: { person: { userId: string } }) => e.person.userId),
    ).not.toContain(h1.userId);
  });

  it('shows after-connect links only to people introduced to the member', async () => {
    await ctx.http
      .put('/v1/profile/social-links')
      .set(as(h1))
      .send({
        links: [
          {
            platform: 'LINKEDIN',
            url: 'https://www.linkedin.com/in/hari-one',
            visibility: 'PUBLIC',
          },
          { platform: 'WEBSITE', url: 'https://hari.example.com', visibility: 'AFTER_CONNECT' },
        ],
      })
      .expect(200);
    const connected = record(
      await ctx.http.get(`/v1/people/${h1.userId}`).set(as(asker)).expect(200),
    );
    expect(connected.body).toMatchObject({ connected: true, name: 'Hari One' });
    expect(connected.body.socialLinks).toHaveLength(2);
    const stranger = record(await ctx.http.get(`/v1/people/${h1.userId}`).set(as(h2)).expect(200));
    expect(stranger.body.connected).toBe(false);
    expect(stranger.body.socialLinks.map((l: { platform: string }) => l.platform)).toEqual([
      'LINKEDIN',
    ]);
  });

  it('exports personal data without contact phones and erases it on request', async () => {
    const exported = record(
      await ctx.http.get('/v1/me/data-export').set(as(h1)).expect(200),
      'owner',
    );
    expect(exported.body.modules.network.connections).toHaveLength(1);
    expect(exported.body.modules.profiles.socialLinks).toHaveLength(2);
    expect(exported.body.account.email).toBe('h1@example.com');

    const mismatch = await ctx.http
      .post('/v1/me/erase')
      .set(as(h4))
      .send({ confirmEmail: 'someone@example.com' })
      .expect(400);
    expect(mismatch.body.code).toBe('CONFIRMATION_MISMATCH');
    await ctx.http
      .post('/v1/me/erase')
      .set(as(h4))
      .send({ confirmEmail: 'h4@example.com' })
      .expect(204);
    await ctx.http.get('/v1/me').set(as(h4)).expect(401);

    const user = await ctx.db.user.findFirstOrThrow({
      where: { id: h4.userId, deletedAt: { not: null } },
      select: { email: true },
    });
    expect(user.email).toBe(`erased+${h4.userId}@erased.invalid`);
    const connections = await ctx.db.connection.findMany({
      where: { ownerId: h4.userId, deletedAt: undefined },
    });
    expect(connections.every((c) => c.deletedAt && !c.contactNameEnc && !c.contactPhoneEnc)).toBe(
      true,
    );
    expect(await ctx.db.session.count({ where: { userId: h4.userId, deletedAt: undefined } })).toBe(
      0,
    );

    await ctx.http
      .post('/v1/me/erase')
      .set(as(root))
      .send({ confirmEmail: 'root@example.com' })
      .expect(409);
  });

  it('shows the contact name to its owner only and never returns the phone', () => {
    expect(responses.length).toBeGreaterThan(30);
    for (const body of responses) {
      expect(body).not.toContain(SECRET_NAME);
      expect(body).not.toContain('9812345678');
    }
    expect(ownerResponses.some((body) => body.includes(SECRET_NAME))).toBe(true);
    for (const body of ownerResponses) expect(body).not.toContain('9812345678');
  });
});
