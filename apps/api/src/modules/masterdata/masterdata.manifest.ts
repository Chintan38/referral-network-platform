import { defineModule } from '@rnp/plugin-sdk';

export const MASTERDATA_MODULE_KEY = 'masterdata';

export const masterDataPermissions = {
  manage: 'masterdata.manage',
} as const;

const P = masterDataPermissions;

export const masterDataManifest = defineModule({
  key: MASTERDATA_MODULE_KEY,
  name: 'Master data',
  version: '0.4.0',
  description:
    'Companies with aliases and fuzzy matching, industries, departments, seniority levels, cities, business categories, business groups with cities, chapters and logos, group memberships (verified by admins), member companies with logos and member categories.',
  kind: 'module',
  required: true,
  enabledByDefault: true,
  dependencies: [{ key: 'core', minVersion: '0.1.0' }],
  permissions: [
    {
      key: P.manage,
      description: 'Create and edit companies, aliases and other master data',
      defaultRoles: ['SUPER_ADMIN', 'ADMIN'],
    },
  ],
  routes: [
    {
      method: 'GET',
      path: '/master/lookups',
      public: true,
      description: 'Industries, departments, seniority levels, cities and business categories',
    },
    {
      method: 'GET',
      path: '/master/companies',
      public: true,
      description: 'Fuzzy company search by name or alias (?q=)',
    },
    {
      method: 'GET',
      path: '/master/groups',
      public: true,
      description: 'Business groups with their cities and chapters',
    },
    {
      method: 'POST',
      path: '/master/companies',
      description:
        'Add a company that is not in the list (unverified); returns the match if it exists',
    },
    { method: 'GET', path: '/me/companies', description: 'My companies' },
    { method: 'POST', path: '/me/companies', description: 'Add a company to my profile' },
    {
      method: 'PATCH',
      path: '/me/companies/:id',
      description: 'Change designation or primary company',
    },
    {
      method: 'DELETE',
      path: '/me/companies/:id',
      description: 'Remove a company from my profile',
    },
    {
      method: 'PUT',
      path: '/me/companies/:id/logo',
      description: 'Upload the logo of my company (multipart "file")',
    },
    { method: 'DELETE', path: '/me/companies/:id/logo', description: 'Remove my company logo' },
    { method: 'GET', path: '/me/categories', description: 'Business categories I work with' },
    { method: 'PUT', path: '/me/categories', description: 'Replace my business categories' },
    { method: 'GET', path: '/me/memberships', description: 'My business group memberships' },
    {
      method: 'POST',
      path: '/me/memberships',
      description:
        'Add a group membership (verified later by an admin); an unlisted chapter is added with it',
    },
    { method: 'DELETE', path: '/me/memberships/:id', description: 'Remove a group membership' },
    {
      method: 'GET',
      path: '/admin/master/companies',
      permission: P.manage,
      description: 'Companies with aliases and member counts (?q=&unverified=)',
    },
    {
      method: 'GET',
      path: '/admin/master/companies/:id',
      permission: P.manage,
      description: 'One company',
    },
    {
      method: 'PATCH',
      path: '/admin/master/companies/:id',
      permission: P.manage,
      description: 'Edit or verify a company',
    },
    {
      method: 'DELETE',
      path: '/admin/master/companies/:id/aliases/:aliasId',
      permission: P.manage,
      description: 'Remove an alias',
    },
    {
      method: 'POST',
      path: '/admin/master/companies/:id/merge',
      permission: P.manage,
      description: 'Merge a duplicate company into another',
    },
    {
      method: 'POST',
      path: '/admin/master/lookups/:kind',
      permission: P.manage,
      description: 'Add an industry, department, seniority level, city or business category',
    },
    {
      method: 'PATCH',
      path: '/admin/master/lookups/:kind/:id',
      permission: P.manage,
      description: 'Rename a lookup entry',
    },
    {
      method: 'DELETE',
      path: '/admin/master/lookups/:kind/:id',
      permission: P.manage,
      description: 'Remove a lookup entry from new choices',
    },
    {
      method: 'POST',
      path: '/admin/master/companies',
      permission: P.manage,
      description: 'Add a company with optional aliases',
    },
    {
      method: 'POST',
      path: '/admin/master/companies/:id/aliases',
      permission: P.manage,
      description: 'Add an alias to a company',
    },
    {
      method: 'GET',
      path: '/admin/master/memberships',
      permission: P.manage,
      description: 'Memberships waiting for review (?status=)',
    },
    {
      method: 'POST',
      path: '/admin/master/memberships/:id/verify',
      permission: P.manage,
      description: 'Confirm a membership; the badge shows as verified',
    },
    {
      method: 'POST',
      path: '/admin/master/memberships/:id/reject',
      permission: P.manage,
      description: 'Reject a membership request',
    },
    {
      method: 'POST',
      path: '/admin/master/groups',
      permission: P.manage,
      description: 'Add a business group',
    },
    {
      method: 'PUT',
      path: '/admin/master/groups/:id/logo',
      permission: P.manage,
      description: 'Upload a group logo (multipart "file")',
    },
    {
      method: 'DELETE',
      path: '/admin/master/groups/:id/logo',
      permission: P.manage,
      description: 'Remove a group logo',
    },
    {
      method: 'POST',
      path: '/admin/master/groups/:id/chapters',
      permission: P.manage,
      description: 'Add a chapter to a group in a city',
    },
    {
      method: 'POST',
      path: '/admin/master/categories',
      permission: P.manage,
      description: 'Add a business category',
    },
    {
      method: 'POST',
      path: '/admin/master/lookups/refresh',
      permission: P.manage,
      description: 'Clear the cached lookup lists',
    },
  ],
  ui: [
    {
      id: 'masterdata.companies',
      slot: 'adminPage',
      label: 'Companies',
      href: '/admin/companies',
      icon: 'building',
      permission: P.manage,
      order: 15,
    },
    {
      id: 'masterdata.lists',
      slot: 'adminPage',
      label: 'Lists',
      href: '/admin/lists',
      icon: 'list',
      permission: P.manage,
      order: 16,
    },
    {
      id: 'masterdata.groups',
      slot: 'adminPage',
      label: 'Business groups',
      href: '/admin/groups',
      icon: 'badge-check',
      permission: P.manage,
      order: 20,
    },
  ],
  settings: [],
  migrations: ['20261027000300_masterdata', '20261104000200_masterdata_categories'],
  tables: [
    'industries',
    'departments',
    'seniority_levels',
    'cities',
    'companies',
    'company_aliases',
    'business_groups',
    'group_cities',
    'group_chapters',
    'memberships',
    'user_companies',
    'business_categories',
    'user_categories',
  ],
  events: { emits: [], handles: [] },
  messageTemplates: [],
});
