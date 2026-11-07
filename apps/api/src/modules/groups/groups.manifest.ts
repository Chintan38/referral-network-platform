import { defineModule } from '@rnp/plugin-sdk';

export const GROUPS_MODULE_KEY = 'groups';

export const groupsPermissions = {
  announce: 'groups.announce',
} as const;

const P = groupsPermissions;

export const groupsManifest = defineModule({
  key: GROUPS_MODULE_KEY,
  name: 'Group spaces',
  version: '0.1.0',
  description:
    'A space for each business group, city and chapter: member directory, announcements, asks feed and leaderboard. Directory, feed and leaderboard reuse the profiles, network and points modules with a group filter.',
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
      key: P.announce,
      description: 'Post and remove announcements in group spaces',
      defaultRoles: ['SUPER_ADMIN', 'ADMIN'],
    },
  ],
  routes: [
    {
      method: 'GET',
      path: '/groups/:id',
      description: 'A group space: cities, chapters, member counts and what the viewer can do',
    },
    {
      method: 'GET',
      path: '/groups/:id/announcements',
      description: 'Announcements for verified members (?cityId=&chapterId=)',
    },
    {
      method: 'POST',
      path: '/groups/:id/announcements',
      permission: P.announce,
      description: 'Post an announcement to a group, a city or a chapter',
    },
    {
      method: 'DELETE',
      path: '/groups/announcements/:id',
      permission: P.announce,
      description: 'Remove an announcement',
    },
  ],
  ui: [
    {
      id: 'groups.spaces',
      slot: 'menu',
      label: 'My groups',
      href: '/groups',
      icon: 'users-round',
      order: 65,
    },
  ],
  settings: [],
  migrations: ['20261106000300_group_spaces'],
  tables: ['group_announcements'],
  events: { emits: [], handles: [] },
  messageTemplates: [
    {
      key: 'groups.announcement',
      channel: 'IN_APP',
      locale: 'en',
      subject: '{{groupName}}: {{title}}',
      bodyText: '{{preview}}',
      variables: ['groupName', 'title', 'preview'],
    },
  ],
});
