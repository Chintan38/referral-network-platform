import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTestApp,
  refreshCookie,
  waitFor,
  WEB_ORIGIN,
  type TestContext,
} from '../helpers/test-app.js';

describe('Email OTP authentication', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('emails a 6-digit code and stores only its hash', async () => {
    const email = 'first@example.com';
    const res = await ctx.http
      .post('/v1/auth/otp/request')
      .send({ email: ' First@Example.com ' })
      .expect(202);
    expect(res.body).toEqual({ status: 'sent', expiresInSeconds: 600, resendAfterSeconds: 60 });

    const code = await ctx.mail.waitForCode(email);
    expect(code).toMatch(/^\d{6}$/);
    const mail = ctx.mail.to(email)[0]!;
    expect(mail.subject).toBe(`${code} is your Referral Network Platform sign-in code`);
    expect(mail.html).toContain(code);

    const row = await ctx.db.otpCode.findFirstOrThrow({ where: { identifier: email } });
    expect(row.codeHash).not.toContain(code);
    expect(row.codeHash).toMatch(/^[0-9a-f]{64}$/);
    const lifetime = row.expiresAt.getTime() - row.createdAt.getTime();
    expect(Math.abs(lifetime - 10 * 60_000)).toBeLessThan(2_000);
  });

  it('rejects a second request inside the resend cooldown', async () => {
    const res = await ctx.http
      .post('/v1/auth/otp/request')
      .send({ email: 'first@example.com' })
      .expect(429);
    expect(res.body.code).toBe('OTP_COOLDOWN');
    expect(res.body.details.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('registers a new user on first successful verification', async () => {
    const email = 'first@example.com';
    const code = await ctx.mail.waitForCode(email);

    const wrong = code === '000000' ? '111111' : '000000';
    const bad = await ctx.http.post('/v1/auth/otp/verify').send({ email, code: wrong }).expect(401);
    expect(bad.body).toMatchObject({ code: 'OTP_INVALID', details: { attemptsRemaining: 4 } });

    const res = await ctx.http
      .post('/v1/auth/otp/verify')
      .set('origin', WEB_ORIGIN)
      .send({ email, code })
      .expect(200);
    expect(res.body.isNewUser).toBe(true);
    expect(res.body.expiresIn).toBe(900);
    expect(res.body.user).toMatchObject({ email, status: 'ACTIVE' });
    expect(res.body.user.roles.map((r: { key: string }) => r.key)).toEqual(['USER']);

    const setCookie = String(res.headers['set-cookie']);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Path=/v1/auth');
    expect(setCookie).toContain('SameSite=Lax');

    const me = await ctx.http
      .get('/v1/me')
      .set('authorization', `Bearer ${res.body.accessToken}`)
      .expect(200);
    expect(me.body.email).toBe(email);
    expect(me.body.emailVerifiedAt).not.toBeNull();

    // The code cannot be used twice.
    await ctx.http.post('/v1/auth/otp/verify').send({ email, code }).expect(401);

    // Welcome notification arrives through the event bus.
    await waitFor(
      () =>
        ctx.db.notification.findFirst({
          where: { userId: res.body.user.id, type: 'core.welcome' },
        }),
      'welcome notification',
    );
  });

  it('locks a code after the maximum number of wrong attempts', async () => {
    const email = 'locked@example.com';
    await ctx.http.post('/v1/auth/otp/request').send({ email }).expect(202);
    const code = await ctx.mail.waitForCode(email);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i += 1) {
      await ctx.http.post('/v1/auth/otp/verify').send({ email, code: wrong }).expect(401);
    }
    const fifth = await ctx.http
      .post('/v1/auth/otp/verify')
      .send({ email, code: wrong })
      .expect(429);
    expect(fifth.body.code).toBe('OTP_TOO_MANY_ATTEMPTS');
    const after = await ctx.http.post('/v1/auth/otp/verify').send({ email, code }).expect(401);
    expect(after.body.code).toBe('OTP_INVALID');
  });

  it('rejects expired codes', async () => {
    const email = 'expired@example.com';
    await ctx.http.post('/v1/auth/otp/request').send({ email }).expect(202);
    const code = await ctx.mail.waitForCode(email);
    await ctx.db.otpCode.updateMany({
      where: { identifier: email },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const res = await ctx.http.post('/v1/auth/otp/verify').send({ email, code }).expect(401);
    expect(res.body.code).toBe('OTP_INVALID');
  });

  it('validates input', async () => {
    const res = await ctx.http
      .post('/v1/auth/otp/request')
      .send({ email: 'not-an-email' })
      .expect(400);
    expect(res.body.code).toBe('BAD_REQUEST');
    await ctx.http
      .post('/v1/auth/otp/verify')
      .send({ email: 'a@example.com', code: '12ab56' })
      .expect(400);
    await ctx.http
      .post('/v1/auth/otp/request')
      .send({ email: 'a@example.com', extra: 1 })
      .expect(400);
  });

  it('rotates refresh tokens and detects reuse', async () => {
    const user = await ctx.signIn('rotate@example.com');

    const first = await ctx.http
      .post('/v1/auth/refresh')
      .set('origin', WEB_ORIGIN)
      .set('cookie', user.cookie)
      .expect(200);
    expect(first.body.accessToken).toBeTypeOf('string');
    const rotatedCookie = refreshCookie(first.headers['set-cookie']);
    expect(rotatedCookie).not.toBe(user.cookie);

    // Parallel refresh with the old cookie inside the grace window: retryable, family intact.
    const parallel = await ctx.http.post('/v1/auth/refresh').set('cookie', user.cookie).expect(401);
    expect(parallel.body.code).toBe('REFRESH_SUPERSEDED');

    // The same old cookie after the grace window is a replay: the whole family is revoked.
    await ctx.db.session.updateMany({
      where: { userId: user.userId, revokedReason: 'ROTATED' },
      data: { revokedAt: new Date(Date.now() - 60_000) },
    });
    const replay = await ctx.http.post('/v1/auth/refresh').set('cookie', user.cookie).expect(401);
    expect(replay.body.code).toBe('REFRESH_REUSED');
    const afterReplay = await ctx.http
      .post('/v1/auth/refresh')
      .set('cookie', rotatedCookie)
      .expect(401);
    expect(afterReplay.body.code).toBe('REFRESH_INVALID');

    const audit = await ctx.db.auditLog.findFirst({
      where: { action: 'auth.refresh_reuse_detected' },
    });
    expect(audit?.actorUserId).toBe(user.userId);
  });

  it('rejects cookie requests from unknown origins', async () => {
    const user = await ctx.signIn('origin@example.com');
    const res = await ctx.http
      .post('/v1/auth/refresh')
      .set('origin', 'https://evil.example')
      .set('cookie', user.cookie)
      .expect(403);
    expect(res.body.code).toBe('ORIGIN_NOT_ALLOWED');
  });

  it('logs out and lists and revokes sessions', async () => {
    const email = 'sessions@example.com';
    const a = await ctx.signIn(email);
    await ctx.db.otpCode.updateMany({
      where: { identifier: email },
      data: { createdAt: new Date(Date.now() - 120_000) },
    });
    const b = await ctx.signIn(email);

    const list = await ctx.http
      .get('/v1/auth/sessions')
      .set('authorization', `Bearer ${b.accessToken}`)
      .expect(200);
    expect(list.body.items).toHaveLength(2);
    expect(list.body.items.filter((s: { current: boolean }) => s.current)).toHaveLength(1);

    const others = await ctx.http
      .post('/v1/auth/sessions/revoke-others')
      .set('authorization', `Bearer ${b.accessToken}`)
      .expect(200);
    expect(others.body.revoked).toBe(1);
    await ctx.http.post('/v1/auth/refresh').set('cookie', a.cookie).expect(401);

    const logout = await ctx.http.post('/v1/auth/logout').set('cookie', b.cookie).expect(204);
    expect(String(logout.headers['set-cookie'])).toContain('rnp_refresh=;');
    await ctx.http.post('/v1/auth/refresh').set('cookie', b.cookie).expect(401);
  });

  it('does not reveal whether an email can sign in when registration is closed', async () => {
    await ctx.settings.update({ 'auth.registration_enabled': false }, null);
    const res = await ctx.http
      .post('/v1/auth/otp/request')
      .send({ email: 'stranger@example.com' })
      .expect(202);
    expect(res.body.status).toBe('sent');
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(ctx.mail.to('stranger@example.com')).toHaveLength(0);
    await ctx.settings.update({ 'auth.registration_enabled': true }, null);
  });

  it('puts new users in PENDING_APPROVAL when approval is required', async () => {
    await ctx.settings.update({ 'auth.require_approval': true }, null);
    const user = await ctx.signIn('pending@example.com');
    const me = await ctx.http
      .get('/v1/me')
      .set('authorization', `Bearer ${user.accessToken}`)
      .expect(200);
    expect(me.body.status).toBe('PENDING_APPROVAL');
    expect(me.body.permissions).toEqual([]);
    const admin = await ctx.http
      .get('/v1/admin/users')
      .set('authorization', `Bearer ${user.accessToken}`)
      .expect(403);
    expect(admin.body.code).toBe('ACCOUNT_PENDING_APPROVAL');
    await ctx.settings.update({ 'auth.require_approval': false }, null);
  });

  it('blocks a user everywhere', async () => {
    const admin = await ctx.signInAsSuperAdmin('root@example.com');
    const victim = await ctx.signIn('blocked@example.com');

    await ctx.http
      .patch(`/v1/admin/users/${victim.userId}/status`)
      .set('authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'BLOCKED', reason: 'spam' })
      .expect(200);

    const me = await ctx.http
      .get('/v1/me')
      .set('authorization', `Bearer ${victim.accessToken}`)
      .expect(401);
    expect(me.body.code).toBe('ACCOUNT_BLOCKED');

    await waitFor(
      async () =>
        (await ctx.db.session.count({
          where: { userId: victim.userId, revokedReason: 'USER_BLOCKED' },
        })) > 0,
      'sessions revoked by event handler',
    );
    await ctx.http.post('/v1/auth/refresh').set('cookie', victim.cookie).expect(401);

    await ctx.db.otpCode.updateMany({
      where: { identifier: victim.email },
      data: { createdAt: new Date(Date.now() - 120_000) },
    });
    const before = ctx.mail.to(victim.email).length;
    await ctx.http.post('/v1/auth/otp/request').send({ email: victim.email }).expect(202);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(ctx.mail.to(victim.email)).toHaveLength(before);
  });

  it('limits code requests per email per hour', async () => {
    const email = 'hourly@example.com';
    for (let i = 0; i < 5; i += 1) {
      await ctx.http.post('/v1/auth/otp/request').send({ email }).expect(202);
      await ctx.db.otpCode.updateMany({
        where: { identifier: email },
        data: { createdAt: new Date(Date.now() - 120_000) },
      });
    }
    const res = await ctx.http.post('/v1/auth/otp/request').send({ email }).expect(429);
    expect(res.body.code).toBe('OTP_RATE_LIMITED');
  });
});
