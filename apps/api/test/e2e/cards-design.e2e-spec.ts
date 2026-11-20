import type {
  AdminCardReport,
  AdminCardThemeDetail,
  AdminCardThemeView,
  CardDailyStats,
  CardDesignView,
  CardOrderView,
  CardTheme,
  CardThemeSummary,
  MyThemeView,
  NfcCardView,
} from '@rnp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RolesService } from '../../src/core/index.js';
import { ThemesService } from '../../src/modules/cards/themes.service.js';
import { MasterDataService } from '../../src/modules/masterdata/masterdata.service.js';
import { createTestApp, type SignedIn, type TestContext } from '../helpers/test-app.js';

const MP4 = Buffer.concat([
  Buffer.from([0, 0, 0, 0x20]),
  Buffer.from('ftypisom'),
  Buffer.alloc(200, 7),
]);

const SHIPPING = {
  name: 'Asha Mehta',
  phone: '+91 98250 12345',
  line1: '12 Alkapuri Society',
  city: 'Vadodara',
  state: 'Gujarat',
  pincode: '390007',
};

describe('Digital cards: theme editor, theme builder, NFC orders and reports', () => {
  let ctx: TestContext;
  let free: SignedIn;
  let pro: SignedIn;
  let holder: SignedIn;
  let admin: SignedIn;
  const as = (user: SignedIn) => ({ authorization: `Bearer ${user.accessToken}` });

  async function createCard(user: SignedIn, username: string, publish = true) {
    await ctx.http
      .post('/v1/cards/me')
      .set(as(user))
      .send({ username, templateKey: 'classic' })
      .expect(201);
    await ctx.http
      .patch('/v1/cards/me')
      .set(as(user))
      .send({
        content: {
          displayName: username,
          tagline: 'Keeps this content',
          contact: { phone: '+91 98250 00000' },
        },
        ...(publish ? { status: 'PUBLISHED' } : {}),
      })
      .expect(200);
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.app.get(MasterDataService).seedReferenceData();
    await ctx.app.get(ThemesService).seedLaunchThemes();
    free = await ctx.signIn('free@example.com');
    pro = await ctx.signIn('pro@example.com');
    holder = await ctx.signIn('holder@example.com');
    admin = await ctx.signIn('admin@example.com');
    // Admins get the Pro card features and the card admin permissions by default.
    await ctx.app.get(RolesService).grant(pro.userId, 'ADMIN', null);
    await ctx.app.get(RolesService).grant(admin.userId, 'ADMIN', null);
    await createCard(free, 'free-member');
    await createCard(pro, 'pro-member');
    await createCard(holder, 'card-holder');
  });

  afterAll(async () => {
    await ctx.close();
  });

  describe('D. member theme editor', () => {
    it('autosaves drafts, previews them and publishes only what the plan allows', async () => {
      const start = (await ctx.http.get('/v1/cards/me/design').set(as(free)).expect(200))
        .body as CardDesignView;
      expect(start.plan).toEqual({ pro: false, maxMyThemes: 1 });
      expect(start.draft).toBeNull();
      expect(start.base.key).toBe('classic');

      // A free edit (colours) plus a Pro edit (layout type).
      const draft: CardTheme = structuredClone(start.applied);
      draft.tokens.colors.primary = '#ff0066';
      draft.layout.type = 'bento';
      const saved = (
        await ctx.http
          .put('/v1/cards/me/design/draft')
          .set(as(free))
          .send({ theme: draft })
          .expect(200)
      ).body as CardDesignView;
      expect(saved.draft?.tokens.colors.primary).toBe('#ff0066');
      expect(saved.draftProChanges).toEqual(['Layout type']);

      // Visitors still see the published look; the owner can preview the draft.
      const live = await ctx.http.get('/v1/public/cards/free-member').expect(200);
      expect(live.body.theme.tokens.colors.primary).not.toBe('#ff0066');
      const preview = await ctx.http
        .get('/v1/cards/me/preview?design=draft')
        .set(as(free))
        .expect(200);
      expect(preview.body.theme.layout.type).toBe('bento');

      const blocked = await ctx.http.post('/v1/cards/me/design/apply').set(as(free)).expect(403);
      expect(blocked.body.code).toBe('PLAN_REQUIRED');
      expect(blocked.body.details.features).toEqual(['Layout type']);

      // Without the Pro change the free member can publish.
      draft.layout.type = start.applied.layout.type;
      await ctx.http
        .put('/v1/cards/me/design/draft')
        .set(as(free))
        .send({ theme: draft })
        .expect(200);
      const applied = (await ctx.http.post('/v1/cards/me/design/apply').set(as(free)).expect(200))
        .body as CardDesignView;
      expect(applied.draft).toBeNull();
      const after = await ctx.http.get('/v1/public/cards/free-member').expect(200);
      expect(after.body.theme.tokens.colors.primary).toBe('#ff0066');
      expect(after.body.content.tagline).toBe('Keeps this content');
      const mine = await ctx.http.get('/v1/cards/me').set(as(free)).expect(200);
      expect(mine.body.card).toMatchObject({ customDesign: true, hasDesignDraft: false });
    });

    it('rejects invalid designs and keeps the theme identity', async () => {
      const { body } = await ctx.http.get('/v1/cards/me/design').set(as(pro)).expect(200);
      const design = body as CardDesignView;
      const bad = structuredClone(design.applied) as unknown as {
        tokens: { colors: { text: string } };
      };
      bad.tokens.colors.text = 'url(javascript:alert(1))';
      const res = await ctx.http
        .put('/v1/cards/me/design/draft')
        .set(as(pro))
        .send({ theme: bad })
        .expect(400);
      expect(res.body.details.errors.join(' ')).toMatch(/tokens\.colors\.text/);

      const renamed = structuredClone(design.applied);
      renamed.meta.id = 'someone-else';
      renamed.custom = { css: '@import url(https://x.example/a.css); .crd-name{color:red}' };
      renamed.effects.tilt = 0.6;
      const saved = (
        await ctx.http
          .put('/v1/cards/me/design/draft')
          .set(as(pro))
          .send({ theme: renamed })
          .expect(200)
      ).body as CardDesignView;
      expect(saved.draft?.meta.id).toBe('classic');
      expect(saved.draft?.custom?.css).toBe('.crd-name{color:red}');
      // Pro members may publish Pro changes.
      expect(saved.draftProChanges).toEqual([]);
      await ctx.http.post('/v1/cards/me/design/apply').set(as(pro)).expect(200);
      const live = await ctx.http.get('/v1/public/cards/pro-member').expect(200);
      expect(live.body.theme.effects.tilt).toBe(0.6);
    });

    it('resets to the theme default and clears customisation when switching theme', async () => {
      const reset = (await ctx.http.post('/v1/cards/me/design/reset').set(as(pro)).expect(200))
        .body as CardDesignView;
      expect(reset.applied).toEqual(reset.baseTheme);

      // Premium themes need Pro.
      const denied = await ctx.http
        .patch('/v1/cards/me')
        .set(as(free))
        .send({ templateKey: 'executive-dark' })
        .expect(403);
      expect(denied.body.code).toBe('PLAN_REQUIRED');
      const switched = await ctx.http
        .patch('/v1/cards/me')
        .set(as(pro))
        .send({ templateKey: 'executive-dark' })
        .expect(200);
      expect(switched.body).toMatchObject({ templateKey: 'executive-dark', customDesign: false });
      expect(switched.body.content.tagline).toBe('Keeps this content');
    });

    it('uploads cover and background videos and serves them in ranges', async () => {
      const upload = await ctx.http
        .post('/v1/cards/me/design/uploads')
        .set(as(pro))
        .attach('file', MP4, 'bg.mp4')
        .expect(201);
      expect(upload.body.kind).toBe('video');
      const part = await ctx.http.get(upload.body.url).set('range', 'bytes=0-9').expect(206);
      expect(part.headers['content-range']).toBe(`bytes 0-9/${MP4.length}`);
      expect(part.headers['content-type']).toBe('video/mp4');
    });

    it('saves My Themes within the plan limit and opens one in the editor', async () => {
      const first = await ctx.http
        .post('/v1/cards/me/themes')
        .set(as(free))
        .send({ name: 'My pink card', from: 'applied' })
        .expect(201);
      expect((first.body.items as MyThemeView[]).map((t) => t.name)).toEqual(['My pink card']);
      const limit = await ctx.http
        .post('/v1/cards/me/themes')
        .set(as(free))
        .send({ name: 'Another', from: 'theme', key: 'minimal-white' })
        .expect(403);
      expect(limit.body.code).toBe('PLAN_REQUIRED');

      // Pro: duplicate a platform theme and another My Theme.
      const dup = await ctx.http
        .post('/v1/cards/me/themes')
        .set(as(pro))
        .send({ name: 'Minimal copy', from: 'theme', key: 'minimal-white' })
        .expect(201);
      const copy = (dup.body.items as MyThemeView[])[0]!;
      expect(copy.baseKey).toBe('minimal-white');
      const again = await ctx.http
        .post('/v1/cards/me/themes')
        .set(as(pro))
        .send({ name: 'Minimal copy 2', from: 'my-theme', id: copy.id })
        .expect(201);
      expect(again.body.items).toHaveLength(2);

      // Opening it switches the base theme in the editor but not for visitors yet.
      const opened = (
        await ctx.http.post(`/v1/cards/me/themes/${copy.id}/open`).set(as(pro)).expect(200)
      ).body as CardDesignView;
      expect(opened.base.key).toBe('minimal-white');
      expect(opened.draft?.meta.id).toBe('minimal-white');
      expect(opened.myThemeId).toBe(copy.id);
      const live = await ctx.http.get('/v1/public/cards/pro-member').expect(200);
      expect(live.body.theme.meta.id).toBe('executive-dark');
      await ctx.http.post('/v1/cards/me/design/apply').set(as(pro)).expect(200);
      const now = await ctx.http.get('/v1/public/cards/pro-member').expect(200);
      expect(now.body.theme.meta.id).toBe('minimal-white');

      await ctx.http
        .patch(`/v1/cards/me/themes/${copy.id}`)
        .set(as(pro))
        .send({ name: 'Renamed' })
        .expect(200);
      const left = await ctx.http.delete(`/v1/cards/me/themes/${copy.id}`).set(as(pro)).expect(200);
      expect(left.body.items).toHaveLength(1);
      // Other members cannot touch it.
      await ctx.http.delete(`/v1/cards/me/themes/${copy.id}`).set(as(free)).expect(404);
    });
  });

  describe('E. admin theme builder', () => {
    it('is for admins only', async () => {
      await ctx.http.get('/v1/admin/card-themes').set(as(free)).expect(403);
    });

    it('creates, versions, publishes, features, exports, imports and restores themes', async () => {
      const created = (
        await ctx.http
          .post('/v1/admin/card-themes')
          .set(as(admin))
          .send({ key: 'jewellery-gold', name: 'Jewellery Gold', fromKey: 'executive-dark' })
          .expect(201)
      ).body as AdminCardThemeDetail;
      expect(created).toMatchObject({ status: 'DRAFT', version: '1.0.0', edited: true });
      expect(created.theme.meta.id).toBe('jewellery-gold');
      const publicList = async () =>
        (
          (await ctx.http.get('/v1/public/card-themes').expect(200)).body
            .items as CardThemeSummary[]
        ).map((t) => t.key);
      expect(await publicList()).not.toContain('jewellery-gold');
      // Drafts still have previews for the builder.
      await ctx.http.get('/v1/public/card-themes/jewellery-gold/preview.svg').expect(200);

      const theme = structuredClone(created.theme);
      theme.tokens.colors.primary = '#d4af37';
      theme.meta.tags = ['jewellery', 'gold'];
      theme.meta.tier = 'free';
      const saved = (
        await ctx.http
          .put('/v1/admin/card-themes/jewellery-gold')
          .set(as(admin))
          .send({ theme })
          .expect(200)
      ).body as AdminCardThemeDetail;
      expect(saved.version).toBe('1.0.1');
      expect(saved.tier).toBe('free');
      expect(saved.versions.map((v) => v.version)).toEqual(['1.0.0']);

      const invalid = structuredClone(theme) as unknown as { layout: { type: string } };
      invalid.layout.type = 'carousel';
      const rejected = await ctx.http
        .put('/v1/admin/card-themes/jewellery-gold')
        .set(as(admin))
        .send({ theme: invalid })
        .expect(400);
      expect(rejected.body.details.errors.join(' ')).toMatch(/layout\.type/);

      await ctx.http
        .patch('/v1/admin/card-themes/jewellery-gold')
        .set(as(admin))
        .send({ status: 'PUBLISHED', featured: true })
        .expect(200);
      expect(await publicList()).toContain('jewellery-gold');

      const exported = await ctx.http
        .get('/v1/admin/card-themes/jewellery-gold/export')
        .set(as(admin))
        .expect(200);
      expect(exported.headers['content-disposition']).toContain('jewellery-gold.theme.json');
      const file = JSON.parse(exported.text) as { theme: CardTheme; demo: unknown };
      expect(file.theme.tokens.colors.primary).toBe('#d4af37');

      // Import as a new theme; the same file again becomes a new version.
      file.theme.meta.id = 'jewellery-silver';
      file.theme.meta.name = 'Jewellery Silver';
      const imported = (
        await ctx.http
          .post('/v1/admin/card-themes/import')
          .set(as(admin))
          .send({ file })
          .expect(201)
      ).body as AdminCardThemeDetail;
      expect(imported).toMatchObject({ key: 'jewellery-silver', status: 'DRAFT' });
      const reimported = (
        await ctx.http
          .post('/v1/admin/card-themes/import')
          .set(as(admin))
          .send({ file })
          .expect(201)
      ).body as AdminCardThemeDetail;
      expect(reimported.versions).toHaveLength(1);
      await ctx.http
        .post('/v1/admin/card-themes/import')
        .set(as(admin))
        .send({ file: { theme: { meta: { id: 'Bad Key' } } } })
        .expect(400);

      const restored = (
        await ctx.http
          .post(`/v1/admin/card-themes/jewellery-gold/versions/${saved.versions[0]!.id}/restore`)
          .set(as(admin))
          .expect(200)
      ).body as AdminCardThemeDetail;
      expect(restored.version).toBe('1.0.2');
      expect(restored.theme.tokens.colors.primary).toBe(created.theme.tokens.colors.primary);

      // An admin-edited launch theme is never overwritten by the seed.
      const classic = (
        await ctx.http.get('/v1/admin/card-themes/classic').set(as(admin)).expect(200)
      ).body as AdminCardThemeDetail;
      await ctx.http
        .patch('/v1/admin/card-themes/classic')
        .set(as(admin))
        .send({ sortOrder: classic.sortOrder })
        .expect(200);
      await ctx.http
        .patch('/v1/admin/card-themes/classic')
        .set(as(admin))
        .send({ status: 'DRAFT' })
        .expect(409);
    });

    it('counts how many cards use each theme', async () => {
      const list = (await ctx.http.get('/v1/admin/card-themes').set(as(admin)).expect(200)).body
        .items as AdminCardThemeView[];
      const classic = list.find((t) => t.key === 'classic')!;
      expect(classic.usage.cards).toBeGreaterThanOrEqual(2);
      expect(classic.usage.customised).toBeGreaterThanOrEqual(1);
      expect(classic.usage.myThemes).toBeGreaterThanOrEqual(1);
      expect(list.find((t) => t.key === 'minimal-white')!.usage.cards).toBe(1);
    });
  });

  describe('F. NFC, orders and physical cards', () => {
    let single: CardOrderView;
    let bulk: CardOrderView;

    it('prices orders, with a bulk discount for companies and chapters', async () => {
      const options = await ctx.http.get('/v1/cards/order-options').set(as(free)).expect(200);
      expect(options.body.kinds.map((k: { kind: string }) => k.kind)).toEqual([
        'NFC',
        'METAL',
        'EMBOSSED',
      ]);

      single = (
        await ctx.http
          .post('/v1/cards/orders')
          .set(as(free))
          .send({
            kind: 'NFC',
            quantity: 1,
            design: { source: 'card-theme', nameOnCard: 'Free Member' },
            shipping: SHIPPING,
          })
          .expect(201)
      ).body as CardOrderView;
      expect(single).toMatchObject({
        status: 'AWAITING_PAYMENT',
        amountPaise: 49900,
        cardUsername: 'free-member',
      });
      expect(single.reference).toMatch(/^CARD-\d{4}-[0-9A-F]{6}$/);

      const noOrg = await ctx.http
        .post('/v1/cards/orders')
        .set(as(pro))
        .send({
          kind: 'METAL',
          quantity: 3,
          design: { source: 'card-theme', nameOnCard: 'Team' },
          shipping: SHIPPING,
        })
        .expect(400);
      expect(noOrg.body.details.errors.join(' ')).toMatch(/organization/);

      const artwork = await ctx.http
        .post('/v1/cards/orders/uploads')
        .set(as(pro))
        .attach('file', Buffer.from('%PDF-1.4\n%artwork\n'), 'front.pdf')
        .expect(201);
      bulk = (
        await ctx.http
          .post('/v1/cards/orders')
          .set(as(pro))
          .send({
            kind: 'NFC',
            quantity: 12,
            design: {
              source: 'upload',
              nameOnCard: 'Titans chapter',
              frontFileId: artwork.body.fileId,
            },
            shipping: SHIPPING,
            organization: { type: 'chapter', name: 'BNI Titans' },
          })
          .expect(201)
      ).body as CardOrderView;
      expect(bulk.amountPaise).toBe(Math.round(49900 * 12 * 0.9));
      expect(bulk.files[artwork.body.fileId]).toBeDefined();
    });

    it('lets admins track orders; production creates NFC chips', async () => {
      await ctx.http.get('/v1/admin/card-orders').set(as(free)).expect(403);
      const queue = await ctx.http
        .get('/v1/admin/card-orders?status=AWAITING_PAYMENT')
        .set(as(admin))
        .expect(200);
      expect(queue.body.items.map((o: { id: string }) => o.id)).toEqual(
        expect.arrayContaining([single.id, bulk.id]),
      );

      const skip = await ctx.http
        .patch(`/v1/admin/card-orders/${single.id}`)
        .set(as(admin))
        .send({ status: 'SHIPPED' })
        .expect(409);
      expect(skip.body.code).toBe('ORDER_STATUS_INVALID');

      await ctx.http
        .patch(`/v1/admin/card-orders/${single.id}`)
        .set(as(admin))
        .send({ status: 'PAID' })
        .expect(200);
      // Paid orders cannot be cancelled by the member any more.
      await ctx.http.post(`/v1/cards/orders/${single.id}/cancel`).set(as(free)).expect(409);
      const producing = await ctx.http
        .patch(`/v1/admin/card-orders/${single.id}`)
        .set(as(admin))
        .send({ status: 'IN_PRODUCTION', note: 'Design approved' })
        .expect(200);
      const chip = producing.body.nfcCards[0] as NfcCardView;
      expect(producing.body.nfcCards).toHaveLength(1);
      expect(chip).toMatchObject({ status: 'ACTIVE', username: 'free-member' });
      expect(chip.url).toMatch(new RegExp(`/t/${chip.shortCode}$`));

      // Tapping the chip opens the card and is counted.
      const tap = await ctx.http.get(`/v1/public/nfc/${chip.shortCode}`).expect(200);
      expect(tap.body).toEqual({ username: 'free-member' });

      await ctx.http
        .patch(`/v1/admin/card-orders/${single.id}`)
        .set(as(admin))
        .send({ status: 'SHIPPED' })
        .expect(400);
      await ctx.http
        .patch(`/v1/admin/card-orders/${single.id}`)
        .set(as(admin))
        .send({ status: 'SHIPPED', tracking: 'DTDC123456' })
        .expect(200);
      const delivered = await ctx.http
        .patch(`/v1/admin/card-orders/${single.id}`)
        .set(as(admin))
        .send({ status: 'DELIVERED' })
        .expect(200);
      expect(delivered.body.history.map((h: { status: string }) => h.status)).toEqual([
        'AWAITING_PAYMENT',
        'PAID',
        'IN_PRODUCTION',
        'SHIPPED',
        'DELIVERED',
      ]);
      expect(await ctx.db.cardAddon.count({ where: { addon: 'nfc' } })).toBe(1);

      const memberView = await ctx.http
        .get(`/v1/cards/orders/${single.id}`)
        .set(as(free))
        .expect(200);
      expect(memberView.body).toMatchObject({ status: 'DELIVERED', tracking: 'DTDC123456' });
      expect(memberView.body.nfcCards[0].taps).toBe(1);
      await ctx.http.get(`/v1/cards/orders/${single.id}`).set(as(pro)).expect(404);
    });

    it('lets bulk orderers assign and swap chips; holders can turn theirs off', async () => {
      await ctx.http
        .patch(`/v1/admin/card-orders/${bulk.id}`)
        .set(as(admin))
        .send({ status: 'PAID' })
        .expect(200);
      const produced = await ctx.http
        .patch(`/v1/admin/card-orders/${bulk.id}`)
        .set(as(admin))
        .send({ status: 'IN_PRODUCTION' })
        .expect(200);
      const chips = produced.body.nfcCards as NfcCardView[];
      expect(chips).toHaveLength(12);
      expect(new Set(chips.map((c) => c.shortCode)).size).toBe(12);
      expect(chips.every((c) => c.status === 'UNASSIGNED')).toBe(true);
      const chip = chips[0]!;
      await ctx.http.get(`/v1/public/nfc/${chip.shortCode}`).expect(404);

      const assigned = await ctx.http
        .patch(`/v1/cards/nfc/${chip.id}`)
        .set(as(pro))
        .send({ username: 'card-holder' })
        .expect(200);
      expect((assigned.body.items as NfcCardView[]).find((c) => c.id === chip.id)).toMatchObject({
        status: 'ACTIVE',
        username: 'card-holder',
        canAssign: true,
      });
      expect(
        (await ctx.http.get(`/v1/public/nfc/${chip.shortCode}`).expect(200)).body.username,
      ).toBe('card-holder');

      // Profile swap: the same chip now opens another card.
      await ctx.http
        .patch(`/v1/cards/nfc/${chip.id}`)
        .set(as(pro))
        .send({ username: 'free-member' })
        .expect(200);
      expect(
        (await ctx.http.get(`/v1/public/nfc/${chip.shortCode}`).expect(200)).body.username,
      ).toBe('free-member');
      await ctx.http
        .patch(`/v1/cards/nfc/${chip.id}`)
        .set(as(pro))
        .send({ username: 'nobody-here' })
        .expect(404);
      await ctx.http
        .patch(`/v1/cards/nfc/${chip.id}`)
        .set(as(pro))
        .send({ username: 'card-holder' })
        .expect(200);

      // The holder sees the chip, can turn it off (lost card) but not reassign it.
      const mine = (await ctx.http.get('/v1/cards/nfc').set(as(holder)).expect(200)).body
        .items as NfcCardView[];
      expect(mine).toHaveLength(1);
      expect(mine[0]!.canAssign).toBe(false);
      await ctx.http
        .patch(`/v1/cards/nfc/${chip.id}`)
        .set(as(holder))
        .send({ username: 'card-holder' })
        .expect(403);
      await ctx.http
        .patch(`/v1/cards/nfc/${chip.id}`)
        .set(as(holder))
        .send({ status: 'DISABLED' })
        .expect(200);
      await ctx.http.get(`/v1/public/nfc/${chip.shortCode}`).expect(404);
      await ctx.http
        .patch(`/v1/cards/nfc/${chip.id}`)
        .set(as(free))
        .send({ status: 'DISABLED' })
        .expect(404);

      // Admins write the chip id and can turn it on again.
      const fixed = await ctx.http
        .patch(`/v1/admin/nfc-cards/${chip.id}`)
        .set(as(admin))
        .send({ chipUid: '04:A2:7F:1B:22:80', status: 'ACTIVE' })
        .expect(200);
      expect(fixed.body.status).toBe('ACTIVE');
      await ctx.http
        .patch(`/v1/admin/nfc-cards/${chips[1]!.id}`)
        .set(as(admin))
        .send({ chipUid: '04:A2:7F:1B:22:80' })
        .expect(409);
    });

    it('lets members cancel before payment', async () => {
      const order = await ctx.http
        .post('/v1/cards/orders')
        .set(as(holder))
        .send({
          kind: 'EMBOSSED',
          quantity: 1,
          design: { source: 'card-theme', nameOnCard: 'Holder' },
          shipping: SHIPPING,
        })
        .expect(201);
      const cancelled = await ctx.http
        .post(`/v1/cards/orders/${order.body.id}/cancel`)
        .set(as(holder))
        .expect(200);
      expect(cancelled.body.status).toBe('CANCELLED');
    });
  });

  describe('G. analytics and gating', () => {
    it('shows owners their numbers per day', async () => {
      await ctx.http
        .post('/v1/public/cards/free-member/events')
        .set('user-agent', 'Mozilla/5.0 (iPhone)')
        .send({ type: 'VIEW', source: 'nfc' })
        .expect(202);
      await ctx.http
        .post('/v1/public/cards/free-member/events')
        .set('user-agent', 'Mozilla/5.0 (iPhone)')
        .send({ type: 'SAVE_CONTACT' })
        .expect(202);
      const daily = (await ctx.http.get('/v1/cards/me/stats/daily').set(as(free)).expect(200))
        .body as CardDailyStats;
      expect(daily.days).toHaveLength(30);
      const today = daily.days[daily.days.length - 1]!;
      expect(today).toMatchObject({ views: 1, taps: 1, saves: 1 });
      expect(daily.sources.nfc).toBe(1);
      expect(daily.devices.mobile).toBe(1);
      expect(daily.taps.SAVE_CONTACT).toBe(1);
    });

    it('gives admins the card and theme usage report', async () => {
      await ctx.http.get('/v1/admin/cards/report').set(as(free)).expect(403);
      const report = (await ctx.http.get('/v1/admin/cards/report').set(as(admin)).expect(200))
        .body as AdminCardReport;
      expect(report.totals).toMatchObject({
        cards: 3,
        published: 3,
        views30Days: 1,
        saves30Days: 1,
      });
      expect(report.totals.nfcActive).toBeGreaterThanOrEqual(2);
      expect(report.topCards[0]).toMatchObject({ username: 'free-member', views: 1, saves: 1 });
      expect(report.themes.find((t) => t.key === 'classic')!.usage.cards).toBeGreaterThanOrEqual(2);
    });
  });
});
