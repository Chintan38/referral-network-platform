import { defineModule } from '@rnp/plugin-sdk';

export const ANALYTICS_MODULE_KEY = 'analytics';

export const analyticsPermissions = {
  /** Platform dashboards and group or chapter reports (aggregates only). */
  platform: 'analytics.platform',
  /** Download platform and group reports as CSV. */
  export: 'analytics.export',
} as const;

const P = analyticsPermissions;

/** Events this module records, and the analytics event types each becomes. */
export const HANDLED_EVENTS = [
  'card.interaction',
  'lead.created',
  'appointment.booked',
  'message.sent',
  'connection.created',
  'ask.created',
  'ask.matched',
  'intro.requested',
  'intro.accepted',
  'intro.declined',
  'intro.confirmed',
  'testimonial.approved',
  'points.awarded',
  'points.level_changed',
  'user.registered',
  'user.logged_in',
  'user.active',
] as const;

export const analyticsManifest = defineModule({
  key: ANALYTICS_MODULE_KEY,
  name: 'Analytics',
  version: '0.2.0',
  description:
    'Append-only analytics events from every module, rolled up per day for fast dashboards: card views and taps, inquiries, chats, referrals, business closed, testimonials and points. Visitors are never identified.',
  kind: 'module',
  required: false,
  enabledByDefault: true,
  dependencies: [
    { key: 'core', minVersion: '0.1.0' },
    { key: 'masterdata', minVersion: '0.3.0' },
    { key: 'profiles', minVersion: '0.2.0' },
  ],
  permissions: [
    {
      key: P.platform,
      description: 'See platform analytics and group or chapter reports (aggregates only)',
      defaultRoles: ['SUPER_ADMIN', 'ADMIN'],
    },
    {
      key: P.export,
      description: 'Download platform and group reports',
      defaultRoles: ['SUPER_ADMIN'],
    },
  ],
  routes: [
    {
      method: 'GET',
      path: '/analytics/me/dashboard',
      description: 'My dashboard numbers for a date range (?from=&to=&compare=)',
    },
    {
      method: 'GET',
      path: '/analytics/me/export',
      description: 'My daily numbers as CSV (?from=&to=)',
    },
    { method: 'GET', path: '/analytics/me/preferences', description: 'Weekly report and goals' },
    {
      method: 'PUT',
      path: '/analytics/me/preferences',
      description: 'Turn the weekly email report on or off and set monthly goals',
    },
    {
      method: 'GET',
      path: '/admin/analytics/overview',
      permission: P.platform,
      description: 'Platform growth, activity, network and card numbers (?from=&to=)',
    },
    {
      method: 'GET',
      path: '/admin/analytics/groups',
      permission: P.platform,
      description: 'A group, city or chapter report (?groupId=&cityId=&chapterId=&from=&to=)',
    },
    {
      method: 'GET',
      path: '/admin/analytics/export',
      permission: P.export,
      description: 'Platform or group report as CSV (?report=overview|groups)',
    },
  ],
  ui: [
    {
      id: 'analytics.admin',
      slot: 'adminPage',
      label: 'Analytics',
      href: '/admin/analytics',
      icon: 'bar-chart',
      permission: P.platform,
      order: 1,
    },
  ],
  settings: [],
  migrations: ['20261120000100_analytics'],
  tables: ['analytics_events', 'daily_stats', 'analytics_preferences'],
  events: { emits: [], handles: [...HANDLED_EVENTS] },
  messageTemplates: [
    {
      key: 'analytics.weekly_report',
      channel: 'EMAIL',
      locale: 'en',
      subject: 'Your week: {{cardViews}} card views, {{inquiries}} inquiries',
      bodyText:
        'Your last 7 days on {{platformName}}:\n\nCard views: {{cardViews}}\nContact actions: {{contactActions}}\nInquiries: {{inquiries}}\nReferrals: {{referrals}}\nPoints earned: {{points}}\n\nSee your dashboard: {{link}}\n\nYou get this email because you turned on the weekly report. Turn it off on the dashboard.',
      bodyHtml:
        '<p>Your last 7 days on {{platformName}}:</p><ul><li>Card views: <strong>{{cardViews}}</strong></li><li>Contact actions: <strong>{{contactActions}}</strong></li><li>Inquiries: <strong>{{inquiries}}</strong></li><li>Referrals: <strong>{{referrals}}</strong></li><li>Points earned: <strong>{{points}}</strong></li></ul><p><a href="{{link}}">See your dashboard</a></p><p style="color:#666">You get this email because you turned on the weekly report. Turn it off on the dashboard.</p>',
      variables: [
        'cardViews',
        'contactActions',
        'inquiries',
        'referrals',
        'points',
        'link',
        'platformName',
      ],
    },
  ],
});
