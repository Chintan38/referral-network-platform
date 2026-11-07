import { defineModule } from '@rnp/plugin-sdk';

export const TESTIMONIALS_MODULE_KEY = 'testimonials';

export const testimonialsPermissions = {
  moderate: 'testimonials.moderate',
} as const;

const P = testimonialsPermissions;

export const testimonialsManifest = defineModule({
  key: TESTIMONIALS_MODULE_KEY,
  name: 'Testimonials',
  version: '0.1.0',
  description:
    'After an introduction works out, the asker writes a testimonial (rating, text, optional deal value). The member who made the introduction approves it before it shows on their profile; admins can feature testimonials on the home page.',
  kind: 'module',
  required: false,
  enabledByDefault: true,
  dependencies: [
    { key: 'core', minVersion: '0.1.0' },
    { key: 'profiles', minVersion: '0.2.0' },
    { key: 'network', minVersion: '0.3.0' },
  ],
  permissions: [
    {
      key: P.moderate,
      description: 'Feature testimonials on the home page',
      defaultRoles: ['SUPER_ADMIN', 'ADMIN'],
    },
  ],
  routes: [
    {
      method: 'POST',
      path: '/testimonials',
      description: 'Write a testimonial for an introduction you asked for',
    },
    {
      method: 'GET',
      path: '/testimonials/received',
      description: 'Testimonials about me, waiting for approval first',
    },
    { method: 'GET', path: '/testimonials/written', description: 'Testimonials I wrote' },
    {
      method: 'POST',
      path: '/testimonials/:id/approve',
      description: 'Approve a testimonial about me: it shows on my profile',
    },
    {
      method: 'POST',
      path: '/testimonials/:id/reject',
      description: 'Reject a testimonial about me',
    },
    {
      method: 'GET',
      path: '/people/:id/testimonials',
      description: 'Approved testimonials about a member, with the average rating',
    },
    {
      method: 'GET',
      path: '/public/testimonials/featured',
      public: true,
      description: 'Testimonials featured on the home page',
    },
    {
      method: 'GET',
      path: '/admin/testimonials',
      permission: P.moderate,
      description: 'Approved testimonials (?featured=)',
    },
    {
      method: 'POST',
      path: '/admin/testimonials/:id/feature',
      permission: P.moderate,
      description: 'Show or hide a testimonial on the home page',
    },
  ],
  ui: [
    {
      id: 'testimonials.mine',
      slot: 'menu',
      label: 'Testimonials',
      href: '/testimonials',
      icon: 'star',
      order: 56,
    },
    {
      id: 'testimonials.admin',
      slot: 'adminPage',
      label: 'Testimonials',
      href: '/admin/testimonials',
      icon: 'star',
      permission: P.moderate,
      order: 31,
    },
  ],
  settings: [],
  migrations: ['20261106000200_testimonials'],
  tables: ['testimonials'],
  events: { emits: ['testimonial.added', 'testimonial.approved'], handles: [] },
  messageTemplates: [
    {
      key: 'testimonials.received',
      channel: 'IN_APP',
      locale: 'en',
      subject: 'New testimonial from {{authorName}}',
      bodyText:
        '{{authorName}} wrote a testimonial about you. Approve it to show it on your profile.',
      variables: ['authorName'],
    },
  ],
});
