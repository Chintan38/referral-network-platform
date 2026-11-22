import { defineModule } from '@rnp/plugin-sdk';

export const ADS_MODULE_KEY = 'ads';

export const adsPermissions = {
  manage: 'ads.manage',
} as const;

const P = adsPermissions;

/**
 * Ads are a feature flag: the module is off until a Super Admin switches it on in Modules.
 * While off, no ad is served and the ad pages and routes are hidden.
 */
export const adsManifest = defineModule({
  key: ADS_MODULE_KEY,
  name: 'Ads',
  version: '0.1.0',
  description:
    'Sponsored placements: advertisers, ads with targeting (city, business category, group, members or guests), schedules, frequency caps, impression and click counts, CTR and ad revenue. Off by default.',
  kind: 'module',
  required: false,
  enabledByDefault: false,
  dependencies: [
    { key: 'core', minVersion: '0.1.0' },
    { key: 'masterdata', minVersion: '0.3.0' },
  ],
  permissions: [
    {
      key: P.manage,
      description: 'Manage advertisers, ads and placements and see ad performance',
      defaultRoles: ['SUPER_ADMIN', 'ADMIN'],
    },
  ],
  routes: [
    {
      method: 'GET',
      path: '/public/ads',
      public: true,
      description: 'Ads for a placement (?placement=); counts impressions, respects frequency caps',
    },
    {
      method: 'GET',
      path: '/public/ads/:id/click',
      public: true,
      description: 'Counts a click and redirects to the advertiser (?p=placement&t=token)',
    },
    {
      method: 'GET',
      path: '/admin/ads',
      permission: P.manage,
      description: 'Ads with their counts',
    },
    { method: 'POST', path: '/admin/ads', permission: P.manage, description: 'Create an ad' },
    {
      method: 'PATCH',
      path: '/admin/ads/:id',
      permission: P.manage,
      description: 'Edit, start, pause or end an ad',
    },
    {
      method: 'POST',
      path: '/admin/ads/uploads',
      permission: P.manage,
      description: 'Upload an ad picture (multipart "file")',
    },
    {
      method: 'GET',
      path: '/admin/ads/report',
      permission: P.manage,
      description: 'Impressions, clicks, CTR and revenue (?from=&to=)',
    },
    {
      method: 'GET',
      path: '/admin/ad-advertisers',
      permission: P.manage,
      description: 'Advertisers',
    },
    {
      method: 'POST',
      path: '/admin/ad-advertisers',
      permission: P.manage,
      description: 'Add an advertiser',
    },
    {
      method: 'PATCH',
      path: '/admin/ad-advertisers/:id',
      permission: P.manage,
      description: 'Edit an advertiser',
    },
    {
      method: 'GET',
      path: '/admin/ad-placements',
      permission: P.manage,
      description: 'Ad placements',
    },
    {
      method: 'PATCH',
      path: '/admin/ad-placements/:id',
      permission: P.manage,
      description: 'Rename, limit or switch off a placement',
    },
  ],
  ui: [
    {
      id: 'ads.admin',
      slot: 'adminPage',
      label: 'Ads',
      href: '/admin/ads',
      icon: 'megaphone',
      permission: P.manage,
      order: 50,
    },
  ],
  settings: [],
  migrations: ['20261123000100_ads'],
  tables: ['ad_advertisers', 'ad_placements', 'ads', 'ad_daily_stats'],
  events: { emits: [], handles: [] },
  messageTemplates: [],
});
