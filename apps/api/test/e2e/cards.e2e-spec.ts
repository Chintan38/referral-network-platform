import type { CardThemeSummary, MyCardView, PublicCardView } from '@rnp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ThemesService } from '../../src/modules/cards/themes.service.js';
import { MasterDataService } from '../../src/modules/masterdata/masterdata.service.js';
import { createTestApp, waitFor, type SignedIn, type TestContext } from '../helpers/test-app.js';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(32, 1),
]);
const PDF = Buffer.from('%PDF-1.4\n% catalogue\n');

/** A weekday at least a week ahead, as YYYY-MM-DD. */
function nextWeekday(weekday: number): string {
  const d = new Date(Date.now() + 7 * 86_400_000);
  while (d.getUTCDay() !== weekday) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

describe('Digital cards: data, theme engine and launch themes', () => {
  let ctx: TestContext;
  let owner: SignedIn;
  let other: SignedIn;
  const as = (user: SignedIn) => ({ authorization: `Bearer ${user.accessToken}` });

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.app.get(MasterDataService).seedReferenceData();
    owner = await ctx.signIn('owner@example.com');
    other = await ctx.signIn('other@example.com');
    await ctx.http
      .patch('/v1/me/profile')
      .set(as(owner))
      .send({ fullName: 'Asha Mehta', designation: 'Founder' })
      .expect(200);
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('seeds the 20 launch themes and the festival pack once', async () => {
    const themes = ctx.app.get(ThemesService);
    expect(await themes.seedLaunchThemes()).toEqual({ created: 23, updated: 0 });
    expect(await themes.seedLaunchThemes()).toEqual({ created: 0, updated: 0 });

    const list = await ctx.http.get('/v1/public/card-themes').expect(200);
    const items = list.body.items as CardThemeSummary[];
    expect(items).toHaveLength(23);
    expect(items[0]).toMatchObject({
      key: 'classic',
      tier: 'free',
      previewUrl: '/v1/public/card-themes/classic/preview.svg',
    });
    expect(items.filter((t) => t.category === '3d')).toHaveLength(6);
  });

  it('serves each theme with a preview image and demo content', async () => {
    const detail = await ctx.http.get('/v1/public/card-themes/3d-metal-embossed').expect(200);
    expect(detail.body.theme.three).toMatchObject({ material: 'gold-embossed' });
    expect(detail.body.demo.displayName).toBe('Asha Mehta');

    const svg = await ctx.http
      .get('/v1/public/card-themes/3d-metal-embossed/preview.svg')
      .expect(200);
    expect(svg.headers['content-type']).toMatch(/image\/svg\+xml/);
    const svgText = Buffer.from(svg.body as Buffer).toString('utf8');
    expect(svgText).toContain('<svg');
    expect(svgText).toContain('Asha Mehta');

    const demo = await ctx.http.get('/v1/public/card-themes/ca-finance/demo-card').expect(200);
    const view = demo.body as PublicCardView;
    expect(view.demo).toBe(true);
    expect(view.content.displayName).toBe('CA Rajesh Shah');
    expect(view.files[view.content.photoFileId!]).toBe(
      '/v1/public/card-themes/ca-finance/demo/photo.svg',
    );
    const photo = await ctx.http
      .get('/v1/public/card-themes/ca-finance/demo/photo.svg')
      .expect(200);
    expect(Buffer.from(photo.body as Buffer).toString('utf8')).toContain('<svg');
    await ctx.http.get('/v1/public/card-themes/ca-finance/demo/evil.svg').expect(404);
    await ctx.http.get('/v1/public/card-themes/no-such-theme').expect(404);
  });

  it('creates a card filled in from the profile', async () => {
    const free = await ctx.http
      .get('/v1/cards/username-available')
      .query({ username: 'asha-mehta' })
      .set(as(owner))
      .expect(200);
    expect(free.body).toEqual({ available: true, problem: null });
    const reserved = await ctx.http
      .get('/v1/cards/username-available')
      .query({ username: 'admin' })
      .set(as(owner))
      .expect(200);
    expect(reserved.body.available).toBe(false);

    const created = await ctx.http
      .post('/v1/cards/me')
      .set(as(owner))
      .send({ username: 'asha-mehta' })
      .expect(201);
    expect(created.body).toMatchObject({
      username: 'asha-mehta',
      status: 'DRAFT',
      templateKey: 'classic',
      content: { displayName: 'Asha Mehta', designation: 'Founder' },
    });
    await ctx.http.post('/v1/cards/me').set(as(owner)).send({ username: 'asha-2' }).expect(409);
    const taken = await ctx.http
      .post('/v1/cards/me')
      .set(as(other))
      .send({ username: 'asha-mehta' })
      .expect(409);
    expect(taken.body.code).toBe('USERNAME_TAKEN');
  });

  it('validates content, keeps it when the theme changes and publishes', async () => {
    const upload = await ctx.http
      .post('/v1/cards/me/uploads')
      .set(as(owner))
      .attach('file', PNG, { filename: 'g.png', contentType: 'image/png' })
      .expect(201);
    expect(upload.body.kind).toBe('image');
    const catalogue = await ctx.http
      .post('/v1/cards/me/uploads')
      .set(as(owner))
      .attach('file', PDF, { filename: 'catalogue.pdf', contentType: 'application/pdf' })
      .expect(201);
    expect(catalogue.body.kind).toBe('document');
    const pdf = await ctx.http.get(catalogue.body.url).expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');

    const bad = await ctx.http
      .patch('/v1/cards/me')
      .set(as(owner))
      .send({ content: { contact: { website: 'javascript:alert(1)' } } })
      .expect(400);
    expect(bad.body.code).toBe('CARD_CONTENT_INVALID');

    const content = {
      displayName: 'Asha Mehta',
      tagline: 'Packaging that travels well',
      contact: {
        phone: '+91 98250 12345',
        email: 'asha@example.com',
        website: 'https://mehta.example',
      },
      services: [{ title: 'Export packaging' }],
      gallery: [{ fileId: upload.body.fileId, caption: 'Our plant' }],
      catalogFileId: catalogue.body.fileId,
      payment: { upiId: 'asha@okhdfc' },
      appointment: {
        enabled: true,
        days: [1, 2, 3, 4, 5],
        start: '10:00',
        end: '12:00',
        slotMinutes: 30,
      },
    };
    await ctx.http.patch('/v1/cards/me').set(as(owner)).send({ content }).expect(200);
    const switched = await ctx.http
      .patch('/v1/cards/me')
      .set(as(owner))
      .send({ templateKey: 'corporate-blue' })
      .expect(200);
    const card = switched.body as MyCardView;
    expect(card.templateKey).toBe('corporate-blue');
    expect(card.content).toMatchObject({
      tagline: 'Packaging that travels well',
      services: [{ title: 'Export packaging' }],
    });
    expect(card.files[upload.body.fileId]).toBe(`/v1/files/${upload.body.fileId}`);

    // Drafts are not public; the owner can preview them.
    await ctx.http.get('/v1/public/cards/asha-mehta').expect(404);
    const preview = await ctx.http.get('/v1/cards/me/preview').set(as(owner)).expect(200);
    expect(preview.body.theme.meta.id).toBe('corporate-blue');

    await ctx.http.patch('/v1/cards/me').set(as(owner)).send({ status: 'PUBLISHED' }).expect(200);
    const view = (await ctx.http.get('/v1/public/cards/asha-mehta').expect(200))
      .body as PublicCardView;
    expect(view).toMatchObject({
      username: 'asha-mehta',
      url: expect.stringMatching(/\/u\/asha-mehta$/),
      demo: false,
      owner: { verified: false, testimonials: [] },
    });
    expect(view.theme.meta.id).toBe('corporate-blue');
    expect(JSON.stringify(view)).not.toContain('owner@example.com');
  });

  it('downloads a vCard', async () => {
    const res = await ctx.http.get('/v1/public/cards/asha-mehta/vcard').expect(200);
    expect(res.headers['content-type']).toMatch(/text\/vcard/);
    expect(res.text).toContain('FN:Asha Mehta');
    expect(res.text).toContain('EMAIL;TYPE=INTERNET:asha@example.com');
  });

  it('counts views and taps without storing who visited', async () => {
    const browser = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile';
    await ctx.http
      .post('/v1/public/cards/asha-mehta/events')
      .set('user-agent', browser)
      .send({ type: 'VIEW', source: 'qr' })
      .expect(202);
    await ctx.http
      .post('/v1/public/cards/asha-mehta/events')
      .set('user-agent', browser)
      .send({ type: 'CALL' })
      .expect(202);
    const bot = await ctx.http
      .post('/v1/public/cards/asha-mehta/events')
      .set('user-agent', 'Googlebot/2.1')
      .send({ type: 'VIEW' })
      .expect(202);
    expect(bot.body.counted).toBe(false);
    const rows = await ctx.db.cardView.findMany();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ source: 'qr', device: 'mobile' });
    expect(rows[0]!.visitorHash).toMatch(/^[0-9a-f]{32}$/);
  });

  it('takes enquiries and tells the owner', async () => {
    await ctx.http
      .post('/v1/public/cards/asha-mehta/leads')
      .send({ name: 'Ravi', message: 'Hi' })
      .expect(400);
    await ctx.http
      .post('/v1/public/cards/asha-mehta/leads')
      .send({ name: 'Spam Bot', email: 'bot@example.com', website: 'http://spam.example' })
      .expect(201);
    await ctx.http
      .post('/v1/public/cards/asha-mehta/leads')
      .send({ name: 'Ravi Kumar', phone: '+91 99000 11111', message: 'Need 500 export cartons' })
      .expect(201);
    const leads = await ctx.http.get('/v1/cards/me/leads').set(as(owner)).expect(200);
    expect(leads.body.items).toEqual([
      expect.objectContaining({ name: 'Ravi Kumar', status: 'NEW' }),
    ]);
    await waitFor(
      () =>
        ctx.db.notification.findFirst({ where: { userId: owner.userId, type: 'cards.new_lead' } }),
      'lead notification',
    );
    const updated = await ctx.http
      .patch(`/v1/cards/me/leads/${leads.body.items[0].id}`)
      .set(as(owner))
      .send({ status: 'CONTACTED' })
      .expect(200);
    expect(updated.body.items[0].status).toBe('CONTACTED');
  });

  it('books free appointment slots, one visitor per slot', async () => {
    const monday = nextWeekday(1);
    const slots = await ctx.http
      .get('/v1/public/cards/asha-mehta/slots')
      .query({ date: monday })
      .expect(200);
    expect(slots.body.times).toEqual(['10:00', '10:30', '11:00', '11:30']);
    const sunday = await ctx.http
      .get('/v1/public/cards/asha-mehta/slots')
      .query({ date: nextWeekday(0) })
      .expect(200);
    expect(sunday.body.times).toEqual([]);

    const booked = await ctx.http
      .post('/v1/public/cards/asha-mehta/appointments')
      .send({ name: 'Ravi Kumar', email: 'ravi@example.com', date: monday, time: '10:30' })
      .expect(201);
    expect(booked.body).toMatchObject({ status: 'REQUESTED' });
    expect(new Date(booked.body.startsAt).toISOString()).toBe(
      new Date(`${monday}T05:00:00Z`).toISOString(),
    );
    const clash = await ctx.http
      .post('/v1/public/cards/asha-mehta/appointments')
      .send({ name: 'Someone', phone: '+91 99000 22222', date: monday, time: '10:30' })
      .expect(409);
    expect(clash.body.code).toBe('SLOT_TAKEN');
    const after = await ctx.http
      .get('/v1/public/cards/asha-mehta/slots')
      .query({ date: monday })
      .expect(200);
    expect(after.body.times).toEqual(['10:00', '11:00', '11:30']);

    const mine = await ctx.http.get('/v1/cards/me/appointments').set(as(owner)).expect(200);
    await ctx.http
      .patch(`/v1/cards/me/appointments/${mine.body.items[0].id}`)
      .set(as(owner))
      .send({ status: 'CONFIRMED' })
      .expect(200);
    await ctx.http
      .patch(`/v1/cards/me/appointments/${mine.body.items[0].id}`)
      .set(as(other))
      .send({ status: 'CANCELLED' })
      .expect(404);
  });

  it('shows the owner their numbers', async () => {
    const stats = await ctx.http.get('/v1/cards/me/stats').set(as(owner)).expect(200);
    expect(stats.body).toEqual({
      last30Days: { VIEW: 1, CALL: 1 },
      uniqueVisitors30Days: 1,
      leads: 1,
      appointments: 1,
    });
  });

  it('lets members report a card; taking it down unpublishes it', async () => {
    const card = await ctx.http.get('/v1/cards/me').set(as(owner)).expect(200);
    await ctx.http
      .post('/v1/reports')
      .set(as(other))
      .send({ targetType: 'CARD', targetId: card.body.card.id, reason: 'FAKE' })
      .expect(201);
    const root = await ctx.signInAsSuperAdmin('root@example.com');
    const queue = await ctx.http.get('/v1/admin/reports').set(as(root)).expect(200);
    expect(queue.body.items[0].target).toMatchObject({ title: '/u/asha-mehta · Asha Mehta' });
    await ctx.http
      .post(`/v1/admin/reports/${queue.body.items[0].id}/resolve`)
      .set(as(root))
      .send({ outcome: 'UPHELD', takeDown: true })
      .expect(200);
    await ctx.http.get('/v1/public/cards/asha-mehta').expect(404);
  });

  it('erases the card with the member', async () => {
    await ctx.http
      .post('/v1/me/erase')
      .set(as(owner))
      .send({ confirmEmail: 'owner@example.com' })
      .expect(204);
    expect(await ctx.db.card.count({ where: { deletedAt: undefined } })).toBe(0);
    expect(await ctx.db.cardLead.count({ where: { deletedAt: undefined } })).toBe(0);
  });
});
