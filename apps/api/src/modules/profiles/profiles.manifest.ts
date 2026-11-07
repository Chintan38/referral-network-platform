import { defineModule } from '@rnp/plugin-sdk';

export const PROFILES_MODULE_KEY = 'profiles';

export const profilesManifest = defineModule({
  key: PROFILES_MODULE_KEY,
  name: 'Profiles',
  version: '0.3.0',
  description:
    'Person profiles as other members see them: photo, companies with logos, categories, group badges, points and referral totals, social links with public or after-connect visibility, the member directory and member-to-member connection requests.',
  kind: 'module',
  required: true,
  enabledByDefault: true,
  dependencies: [
    { key: 'core', minVersion: '0.1.0' },
    { key: 'masterdata', minVersion: '0.3.0' },
  ],
  permissions: [],
  routes: [
    { method: 'GET', path: '/profile/social-links', description: 'My social links' },
    { method: 'PUT', path: '/profile/social-links', description: 'Replace my social links' },
    {
      method: 'GET',
      path: '/people',
      description:
        'Find members (?q=&categoryId=&cityId=&groupId=&chapterId=&industryId=&level=&minPoints=), highest points first',
    },
    {
      method: 'GET',
      path: '/public/browse',
      public: true,
      description:
        'Browse people (?q=&categoryId=): members, and contacts members listed with consent; name, company and category only',
    },
    {
      method: 'GET',
      path: '/people/suggestions',
      description: 'Members to suggest for an ask in a business category (?categoryId=&cityId=)',
    },
    {
      method: 'GET',
      path: '/people/:id',
      description:
        'A member profile: companies, categories, badges, points, business given and received, visible links',
    },
    { method: 'POST', path: '/people/:id/connect', description: 'Send a connection request' },
    {
      method: 'GET',
      path: '/member-connections',
      description: 'My connection requests (received and sent) and connected members',
    },
    {
      method: 'POST',
      path: '/member-connections/:id/accept',
      description: 'Accept a connection request',
    },
    {
      method: 'POST',
      path: '/member-connections/:id/decline',
      description: 'Decline a connection request',
    },
    {
      method: 'DELETE',
      path: '/member-connections/:id',
      description: 'Cancel a sent request or remove a connection',
    },
  ],
  ui: [
    {
      id: 'profiles.directory',
      slot: 'menu',
      label: 'Find members',
      href: '/people',
      icon: 'users',
      order: 60,
    },
    {
      id: 'profiles.member-connections',
      slot: 'menu',
      label: 'Member network',
      href: '/member-connections',
      icon: 'handshake',
      order: 70,
    },
    {
      id: 'profiles.my-profile',
      slot: 'menu',
      label: 'My profile',
      href: '/people/me',
      icon: 'user',
      order: 80,
    },
    {
      id: 'profiles.privacy',
      slot: 'settingsPage',
      label: 'Privacy and data',
      href: '/settings/privacy',
      icon: 'shield',
      order: 40,
    },
  ],
  settings: [],
  migrations: ['20261101000200_profiles', '20261104000300_member_connections'],
  tables: ['social_links', 'member_connections'],
  events: { emits: [], handles: [] },
  messageTemplates: [
    {
      key: 'profiles.connection_request',
      channel: 'IN_APP',
      locale: 'en',
      subject: 'New connection request',
      bodyText: '{{memberName}} wants to connect with you.',
      variables: ['memberName'],
    },
    {
      key: 'profiles.connection_accepted',
      channel: 'IN_APP',
      locale: 'en',
      subject: 'Connection accepted',
      bodyText: '{{memberName}} accepted your connection request.',
      variables: ['memberName'],
    },
  ],
});
