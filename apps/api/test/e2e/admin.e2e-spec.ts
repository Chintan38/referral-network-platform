import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, waitFor, type SignedIn, type TestContext } from '../helpers/test-app.js';

describe('Administration', () => {
  let ctx: TestContext;
  let root: SignedIn;
  let member: SignedIn;

  const as = (user: SignedIn) => ({ authorization: `Bearer ${user.accessToken}` });

  beforeAll(async () => {
    ctx = await createTestApp();
    root = await ctx.signInAsSuperAdmin('root@example.com');
    member = await ctx.signIn('member@example.com');
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('denies admin endpoints to normal users by permission', async () => {
    const res = await ctx.http.get('/v1/admin/users').set(as(member)).expect(403);
    expect(res.body).toMatchObject({
      code: 'PERMISSION_DENIED',
      details: { missing: ['user.read'] },
    });
    await ctx.http.get('/v1/admin/users').expect(401);
  });

  it('searches users', async () => {
    const res = await ctx.http
      .get('/v1/admin/users')
      .query({ search: 'MEMBER' })
      .set(as(root))
      .expect(200);
    expect(res.body.total).toBe(1);
    expect(res.body.items[0].email).toBe('member@example.com');
  });

  it('creates an admin account; admins can read users but not settings', async () => {
    const created = await ctx.http
      .post('/v1/admin/users')
      .set(as(root))
      .send({ email: 'Moderator@Example.com', fullName: 'Mod One', roleKey: 'ADMIN' })
      .expect(201);
    expect(created.body.email).toBe('moderator@example.com');
    expect(created.body.userRoles.map((r: { role: { key: string } }) => r.role.key).sort()).toEqual(
      ['ADMIN', 'USER'],
    );

    await ctx.http
      .post('/v1/admin/users')
      .set(as(root))
      .send({ email: 'moderator@example.com' })
      .expect(409);

    const moderator = await ctx.signIn('moderator@example.com');
    await ctx.http.get('/v1/admin/users').set(as(moderator)).expect(200);
    await ctx.http.get('/v1/admin/settings').set(as(moderator)).expect(403);
    await ctx.http.get('/v1/admin/roles').set(as(moderator)).expect(200);
    await ctx.http
      .post(`/v1/admin/users/${member.userId}/roles`)
      .set(as(moderator))
      .send({ roleKey: 'ADMIN' })
      .expect(403);
  });

  it('changes role permissions and applies them immediately', async () => {
    const moderator = await ctx.signIn('moderator2@example.com');
    await ctx.http
      .post(`/v1/admin/users/${moderator.userId}/roles`)
      .set(as(root))
      .send({ roleKey: 'ADMIN' })
      .expect(200);
    await ctx.http.get('/v1/admin/users').set(as(moderator)).expect(200);

    const roles = await ctx.http.get('/v1/admin/roles').set(as(root)).expect(200);
    const adminRole = roles.body.items.find((r: { key: string }) => r.key === 'ADMIN');
    const withoutRead = adminRole.permissions.filter((p: string) => p !== 'user.read');
    await ctx.http
      .put('/v1/admin/roles/ADMIN/permissions')
      .set(as(root))
      .send({ permissionKeys: withoutRead })
      .expect(200);
    await ctx.http.get('/v1/admin/users').set(as(moderator)).expect(403);

    await ctx.http
      .put('/v1/admin/roles/ADMIN/permissions')
      .set(as(root))
      .send({ permissionKeys: adminRole.permissions })
      .expect(200);
    await ctx.http.get('/v1/admin/users').set(as(moderator)).expect(200);

    const locked = await ctx.http
      .put('/v1/admin/roles/SUPER_ADMIN/permissions')
      .set(as(root))
      .send({ permissionKeys: [] })
      .expect(409);
    expect(locked.body.code).toBe('ROLE_LOCKED');

    const unknown = await ctx.http
      .put('/v1/admin/roles/ADMIN/permissions')
      .set(as(root))
      .send({ permissionKeys: ['nope.nothing'] })
      .expect(400);
    expect(unknown.body.code).toBe('PERMISSION_UNKNOWN');
  });

  it('keeps at least one super admin and blocks self status changes', async () => {
    const res = await ctx.http
      .delete(`/v1/admin/users/${root.userId}/roles/SUPER_ADMIN`)
      .set(as(root))
      .expect(409);
    expect(res.body.code).toBe('LAST_SUPER_ADMIN');
    const self = await ctx.http
      .patch(`/v1/admin/users/${root.userId}/status`)
      .set(as(root))
      .send({ status: 'BLOCKED' })
      .expect(409);
    expect(self.body.code).toBe('CANNOT_CHANGE_OWN_STATUS');
  });

  it('revokes and re-grants a role (soft delete and restore)', async () => {
    await ctx.http
      .post(`/v1/admin/users/${member.userId}/roles`)
      .set(as(root))
      .send({ roleKey: 'ADMIN' })
      .expect(200);
    await ctx.http.delete(`/v1/admin/users/${member.userId}/roles/ADMIN`).set(as(root)).expect(200);
    await ctx.http.get('/v1/admin/users').set(as(member)).expect(403);
    const regrant = await ctx.http
      .post(`/v1/admin/users/${member.userId}/roles`)
      .set(as(root))
      .send({ roleKey: 'ADMIN' })
      .expect(200);
    expect(
      regrant.body.userRoles.some((r: { role: { key: string } }) => r.role.key === 'ADMIN'),
    ).toBe(true);
    const rows = await ctx.db.userRole.count({
      where: { userId: member.userId, deletedAt: undefined },
    });
    expect(rows).toBe(2);
    await ctx.http.delete(`/v1/admin/users/${member.userId}/roles/ADMIN`).set(as(root)).expect(200);
  });

  it('approves pending users and notifies them', async () => {
    await ctx.settings.update({ 'auth.require_approval': true }, null);
    const pending = await ctx.signIn('waiting@example.com');
    await ctx.settings.update({ 'auth.require_approval': false }, null);

    const list = await ctx.http
      .get('/v1/admin/users')
      .query({ status: 'PENDING_APPROVAL' })
      .set(as(root))
      .expect(200);
    expect(list.body.items.map((u: { email: string }) => u.email)).toEqual(['waiting@example.com']);

    await ctx.http
      .patch(`/v1/admin/users/${pending.userId}/status`)
      .set(as(root))
      .send({ status: 'ACTIVE' })
      .expect(200);

    const email = await waitFor(
      () => ctx.mail.to('waiting@example.com').find((m) => m.subject.includes('approved')),
      'approval email',
    );
    expect(email.text).toContain('http://localhost:3000/login');
    await waitFor(
      () =>
        ctx.db.notification.findFirst({
          where: { userId: pending.userId, type: 'core.account_approved' },
        }),
      'approval notification',
    );

    const notifications = await ctx.http.get('/v1/notifications').set(as(pending)).expect(200);
    expect(notifications.body.items.map((n: { type: string }) => n.type)).toContain(
      'core.account_approved',
    );
    const count = await ctx.http.get('/v1/notifications/unread-count').set(as(pending)).expect(200);
    expect(count.body.count).toBeGreaterThanOrEqual(1);
    await ctx.http.post('/v1/notifications/read-all').set(as(pending)).expect(200);
    const after = await ctx.http.get('/v1/notifications/unread-count').set(as(pending)).expect(200);
    expect(after.body.count).toBe(0);
  });

  it('masks secret settings, validates values and audits changes', async () => {
    const update = await ctx.http
      .patch('/v1/admin/settings')
      .set(as(root))
      .send({
        values: {
          'platform.name': 'Vadodara Referral Club',
          'platform.brand_color': '#0f766e',
          'email.resend_api_key': 're_test_secret_value',
        },
      })
      .expect(200);
    const all = update.body.groups.flatMap((g: { settings: unknown[] }) => g.settings) as Array<{
      key: string;
      value: unknown;
      isSet: boolean;
    }>;
    const secret = all.find((s) => s.key === 'email.resend_api_key')!;
    expect(secret).toMatchObject({ value: null, isSet: true });
    expect(JSON.stringify(update.body)).not.toContain('re_test_secret_value');

    const stored = await ctx.db.setting.findUniqueOrThrow({
      where: { key: 'email.resend_api_key' },
    });
    expect(stored.encryptedValue).toMatch(/^v1:k1:/);
    expect(stored.value).toBeNull();
    expect(await ctx.settings.get('email.resend_api_key')).toBe('re_test_secret_value');

    const pub = await ctx.http.get('/v1/settings/public').expect(200);
    expect(pub.body['platform.name']).toBe('Vadodara Referral Club');
    expect(pub.body).not.toHaveProperty('email.provider');

    const invalid = await ctx.http
      .patch('/v1/admin/settings')
      .set(as(root))
      .send({
        values: { 'platform.brand_color': 'teal', 'auth.otp_ttl_minutes': 0, 'nope.key': 1 },
      })
      .expect(400);
    expect(invalid.body.code).toBe('SETTINGS_INVALID');
    expect(invalid.body.details.errors).toHaveLength(3);

    const audit = await ctx.http
      .get('/v1/admin/audit-logs')
      .query({ action: 'settings.updated' })
      .set(as(root))
      .expect(200);
    const entry = audit.body.items.find(
      (a: { metadata: { values: Record<string, unknown> } }) =>
        'email.resend_api_key' in a.metadata.values,
    );
    expect(entry.metadata.values['email.resend_api_key']).toBe('[updated]');
    expect(JSON.stringify(audit.body)).not.toContain('re_test_secret_value');
  });

  it('edits and resets message templates', async () => {
    const list = await ctx.http.get('/v1/admin/message-templates').set(as(root)).expect(200);
    const otp = list.body.items.find(
      (t: { key: string; channel: string }) => t.key === 'auth.otp' && t.channel === 'EMAIL',
    );

    const bad = await ctx.http
      .put(`/v1/admin/message-templates/${otp.id}`)
      .set(as(root))
      .send({ subject: 'Code {{code}} for {{unknownVar}}', bodyText: 'Code {{code}}' })
      .expect(400);
    expect(bad.body.details.unknown).toEqual(['unknownVar']);

    await ctx.http
      .put(`/v1/admin/message-templates/${otp.id}`)
      .set(as(root))
      .send({
        subject: 'Login code: {{code}}',
        bodyText: 'Use {{code}} within {{ttlMinutes}} minutes.',
      })
      .expect(200);
    await ctx.signIn('template-check@example.com');
    expect(ctx.mail.to('template-check@example.com')[0]!.subject).toMatch(/^Login code: \d{6}$/);

    const reset = await ctx.http
      .post(`/v1/admin/message-templates/${otp.id}/reset`)
      .set(as(root))
      .expect(200);
    expect(reset.body.isCustomized).toBe(false);
    expect(reset.body.subject).toBe('{{code}} is your {{platformName}} sign-in code');
  });

  it('keeps the audit log append-only', async () => {
    await expect(ctx.db.auditLog.updateMany({ data: { action: 'tampered' } })).rejects.toThrow();
    await expect(ctx.db.auditLog.deleteMany({})).rejects.toThrow();
  });

  it('updates own profile', async () => {
    const res = await ctx.http
      .patch('/v1/me/profile')
      .set(as(member))
      .send({ fullName: '  Asha Mehta ', locale: 'gu', timezone: 'Asia/Kolkata' })
      .expect(200);
    expect(res.body.profile).toEqual({
      fullName: 'Asha Mehta',
      locale: 'gu',
      timezone: 'Asia/Kolkata',
      designation: null,
      cityId: null,
      bio: null,
      phone: null,
      languages: [],
      leaderboardOptOut: false,
      emailNotifications: true,
      photoFileId: null,
      verifiedAt: null,
    });
    await ctx.http.patch('/v1/me/profile').set(as(member)).send({ locale: 'xx' }).expect(400);

    const details = await ctx.http
      .patch('/v1/me/profile')
      .set(as(member))
      .send({
        designation: ' Purchase Manager ',
        phone: '+91 98000 00000',
        languages: ['English', 'Gujarati'],
        leaderboardOptOut: true,
      })
      .expect(200);
    expect(details.body.profile).toMatchObject({
      designation: 'Purchase Manager',
      phone: '+919800000000',
      languages: ['English', 'Gujarati'],
      leaderboardOptOut: true,
    });
    const cleared = await ctx.http
      .patch('/v1/me/profile')
      .set(as(member))
      .send({ designation: '', phone: null })
      .expect(200);
    expect(cleared.body.profile).toMatchObject({ designation: null, phone: null });
    await ctx.http.patch('/v1/me/profile').set(as(member)).send({ phone: '12345' }).expect(400);
    const badCity = await ctx.http
      .patch('/v1/me/profile')
      .set(as(member))
      .send({ cityId: '00000000-0000-4000-8000-000000000000' })
      .expect(400);
    expect(badCity.body.code).toBe('CITY_NOT_FOUND');
  });
});
