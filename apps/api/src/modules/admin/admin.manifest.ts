import { defineModule } from '@rnp/plugin-sdk';

export const ADMIN_MODULE_KEY = 'admin';

export const adminPermissions = {
  moderate: 'admin.moderate',
  support: 'admin.support',
  announce: 'admin.announce',
  stats: 'admin.stats',
} as const;

const P = adminPermissions;

export const adminManifest = defineModule({
  key: ADMIN_MODULE_KEY,
  name: 'Admin tools',
  version: '0.1.0',
  description:
    'Reports and moderation queues, platform announcements, support tickets and the admin overview. Moderators see reported content, never the contact details of a Give.',
  kind: 'module',
  required: true,
  enabledByDefault: true,
  dependencies: [
    { key: 'core', minVersion: '0.1.0' },
    { key: 'profiles', minVersion: '0.2.0' },
  ],
  permissions: [
    {
      key: P.moderate,
      description: 'Review reports and take down content',
      defaultRoles: ['SUPER_ADMIN', 'ADMIN'],
    },
    {
      key: P.support,
      description: 'Answer support tickets',
      defaultRoles: ['SUPER_ADMIN', 'ADMIN'],
    },
    {
      key: P.announce,
      description: 'Publish platform announcements',
      defaultRoles: ['SUPER_ADMIN', 'ADMIN'],
    },
    {
      key: P.stats,
      description: 'See platform statistics',
      defaultRoles: ['SUPER_ADMIN', 'ADMIN'],
    },
  ],
  routes: [
    { method: 'POST', path: '/reports', description: 'Report content or a member' },
    {
      method: 'GET',
      path: '/admin/reports',
      permission: P.moderate,
      description: 'Reports with the reported content (?status=)',
    },
    {
      method: 'POST',
      path: '/admin/reports/:id/resolve',
      permission: P.moderate,
      description: 'Uphold or dismiss a report; optionally take the content down and penalise',
    },
    {
      method: 'GET',
      path: '/admin/moderation/types',
      permission: P.moderate,
      description: 'Kinds of content that can be moderated',
    },
    {
      method: 'GET',
      path: '/admin/moderation/:type/recent',
      permission: P.moderate,
      description: 'Newest content of a kind, for proactive review',
    },
    {
      method: 'POST',
      path: '/admin/moderation/:type/:id/take-down',
      permission: P.moderate,
      description: 'Take content down without a report',
    },
    {
      method: 'GET',
      path: '/announcements/current',
      description: 'Platform announcements to show now',
    },
    {
      method: 'GET',
      path: '/admin/announcements',
      permission: P.announce,
      description: 'All platform announcements',
    },
    {
      method: 'POST',
      path: '/admin/announcements',
      permission: P.announce,
      description: 'Publish a platform announcement',
    },
    {
      method: 'DELETE',
      path: '/admin/announcements/:id',
      permission: P.announce,
      description: 'Remove a platform announcement',
    },
    { method: 'GET', path: '/support/tickets', description: 'My support tickets' },
    { method: 'POST', path: '/support/tickets', description: 'Open a support ticket' },
    { method: 'GET', path: '/support/tickets/:id', description: 'One of my tickets' },
    {
      method: 'POST',
      path: '/support/tickets/:id/messages',
      description: 'Reply to my ticket',
    },
    { method: 'POST', path: '/support/tickets/:id/close', description: 'Close my ticket' },
    {
      method: 'GET',
      path: '/admin/support/tickets',
      permission: P.support,
      description: 'Support tickets (?status=)',
    },
    {
      method: 'GET',
      path: '/admin/support/tickets/:id',
      permission: P.support,
      description: 'A support ticket with its messages',
    },
    {
      method: 'POST',
      path: '/admin/support/tickets/:id/messages',
      permission: P.support,
      description: 'Answer a ticket',
    },
    {
      method: 'POST',
      path: '/admin/support/tickets/:id/status',
      permission: P.support,
      description: 'Close or reopen a ticket',
    },
    {
      method: 'GET',
      path: '/admin/stats',
      permission: P.stats,
      description: 'Platform statistics for the admin overview',
    },
  ],
  ui: [
    {
      id: 'admin.support',
      slot: 'settingsPage',
      label: 'Help and support',
      href: '/support',
      icon: 'life-buoy',
      order: 90,
    },
    {
      id: 'admin.moderation',
      slot: 'adminPage',
      label: 'Moderation',
      href: '/admin/moderation',
      icon: 'flag',
      permission: P.moderate,
      order: 2,
    },
    {
      id: 'admin.support-queue',
      slot: 'adminPage',
      label: 'Support tickets',
      href: '/admin/support',
      icon: 'life-buoy',
      permission: P.support,
      order: 3,
    },
    {
      id: 'admin.announcements',
      slot: 'adminPage',
      label: 'Announcements',
      href: '/admin/announcements',
      icon: 'megaphone',
      permission: P.announce,
      order: 4,
    },
  ],
  settings: [],
  migrations: ['20261108000200_admin'],
  tables: ['reports', 'platform_announcements', 'support_tickets', 'support_messages'],
  events: { emits: ['report.created', 'report.resolved'], handles: [] },
  messageTemplates: [
    {
      key: 'admin.report_reviewed',
      channel: 'IN_APP',
      locale: 'en',
      subject: 'We reviewed your report',
      bodyText: 'Thank you. A moderator reviewed your report and {{result}}.',
      variables: ['result'],
    },
    {
      key: 'admin.ticket_reply',
      channel: 'IN_APP',
      locale: 'en',
      subject: 'Support replied: {{subject}}',
      bodyText: '{{preview}}',
      variables: ['subject', 'preview'],
    },
    {
      key: 'admin.ticket_reply',
      channel: 'EMAIL',
      locale: 'en',
      subject: 'Support replied: {{subject}}',
      bodyText:
        'Our support team answered your ticket:\n\n{{preview}}\n\nOpen the ticket: {{link}}\n\n{{platformName}}',
      bodyHtml:
        '<p>Our support team answered your ticket:</p><blockquote>{{preview}}</blockquote><p><a href="{{link}}">Open the ticket</a></p><p>{{platformName}}</p>',
      variables: ['subject', 'preview', 'link', 'platformName'],
    },
  ],
});
