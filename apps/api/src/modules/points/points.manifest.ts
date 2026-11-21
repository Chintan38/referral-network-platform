import { defineModule } from '@rnp/plugin-sdk';
import { DEFAULT_LEVEL_THRESHOLDS, DEFAULT_POINT_VALUES } from '@rnp/shared';

export const POINTS_MODULE_KEY = 'points';

export const pointsPermissions = {
  manage: 'points.manage',
} as const;

export const pointsSettings = {
  introAccepted: 'points.intro_accepted',
  introGiven: 'points.intro_given',
  businessClosed: 'points.business_closed',
  businessPerLakh: 'points.business_closed_per_lakh',
  testimonialReceived: 'points.testimonial_received',
  profileComplete: 'points.profile_complete',
  monthlyStreak: 'points.monthly_streak',
  spamReportUpheld: 'points.spam_report_upheld',
  pairMonthlyCap: 'points.pair_monthly_cap',
  silver: 'points.level_silver',
  gold: 'points.level_gold',
  platinum: 'points.level_platinum',
} as const;

const S = pointsSettings;
const P = pointsPermissions;

const rule = (key: string, label: string, value: number, order: number, description?: string) => ({
  key,
  label,
  ...(description ? { description } : {}),
  type: 'integer' as const,
  default: value,
  min: -1000,
  max: 1000,
  public: true,
  group: 'Points for activities',
  order,
});

const level = (key: string, label: string, value: number, order: number) => ({
  key,
  label,
  type: 'integer' as const,
  default: value,
  min: 1,
  max: 1_000_000,
  public: true,
  group: 'Levels',
  order,
});

export const pointsManifest = defineModule({
  key: POINTS_MODULE_KEY,
  name: 'Points',
  version: '0.1.0',
  description:
    'Append-only points ledger with configurable rules and anti-cheat (both sides confirm, per-pair monthly cap, admin reversal), levels Bronze to Platinum, achievement badges and leaderboards.',
  kind: 'module',
  required: false,
  enabledByDefault: true,
  dependencies: [
    { key: 'core', minVersion: '0.1.0' },
    { key: 'masterdata', minVersion: '0.3.0' },
    { key: 'profiles', minVersion: '0.2.0' },
    { key: 'network', minVersion: '0.3.0' },
  ],
  permissions: [
    {
      key: P.manage,
      description: 'Adjust and reverse points, rebuild the ledger',
      defaultRoles: ['SUPER_ADMIN', 'ADMIN'],
    },
  ],
  routes: [
    {
      method: 'GET',
      path: '/points/me',
      description: 'My points, level, achievements, rank in my city and what earns points',
    },
    { method: 'GET', path: '/points/history', description: 'My points history' },
    {
      method: 'GET',
      path: '/public/leaderboard',
      public: true,
      description: 'Top 10 members by points (?period=all|month&cityId=&groupId=)',
    },
    {
      method: 'GET',
      path: '/admin/points/entries',
      permission: P.manage,
      description: 'Ledger entries, newest first (?userId=)',
    },
    {
      method: 'POST',
      path: '/admin/points/adjust',
      permission: P.manage,
      description: 'Add or remove points for a member, with a reason',
    },
    {
      method: 'POST',
      path: '/admin/points/entries/:id/reverse',
      permission: P.manage,
      description: 'Reverse a ledger entry',
    },
    {
      method: 'POST',
      path: '/admin/points/rebuild',
      permission: P.manage,
      description: 'Add missing entries for past introductions (safe to repeat)',
    },
  ],
  ui: [
    {
      id: 'points.my-points',
      slot: 'menu',
      label: 'My points',
      href: '/points',
      icon: 'trophy',
      order: 55,
    },
    {
      id: 'points.admin',
      slot: 'adminPage',
      label: 'Points',
      href: '/admin/points',
      icon: 'trophy',
      permission: P.manage,
      order: 30,
    },
  ],
  settings: [
    rule(
      S.introAccepted,
      'Holder accepts an introduction request',
      DEFAULT_POINT_VALUES.INTRO_ACCEPTED,
      0,
    ),
    rule(
      S.introGiven,
      'Introduction confirmed by both members',
      DEFAULT_POINT_VALUES.INTRO_GIVEN,
      1,
      'Given to the holder only when the asker and the holder both record a positive outcome.',
    ),
    rule(
      S.businessClosed,
      'Business closed through an introduction',
      DEFAULT_POINT_VALUES.BUSINESS_CLOSED,
      2,
      'Given to the holder when both members record business closed.',
    ),
    {
      key: S.businessPerLakh,
      label: 'Extra points per ₹1 lakh of closed business',
      description: 'Scales the business closed points by deal value. 0 turns scaling off.',
      type: 'integer',
      default: 0,
      min: 0,
      max: 100,
      public: true,
      group: 'Points for activities',
      order: 3,
    },
    rule(
      S.testimonialReceived,
      'Testimonial received (after approval)',
      DEFAULT_POINT_VALUES.TESTIMONIAL_RECEIVED,
      4,
    ),
    rule(
      S.profileComplete,
      'Profile completed (name, photo, designation, city, company)',
      DEFAULT_POINT_VALUES.PROFILE_COMPLETE,
      5,
    ),
    rule(
      S.monthlyStreak,
      'Active two months in a row',
      DEFAULT_POINT_VALUES.MONTHLY_STREAK,
      6,
      'Given once a month when a member earns points this month and earned some last month.',
    ),
    rule(S.spamReportUpheld, 'Spam report upheld', DEFAULT_POINT_VALUES.SPAM_REPORT_UPHELD, 7),
    {
      key: S.pairMonthlyCap,
      label: 'Most points one member can earn from the same member per month',
      description: 'Anti-cheat: stops two members trading introductions for points.',
      type: 'integer',
      default: 100,
      min: 0,
      max: 100_000,
      group: 'Anti-cheat',
      order: 10,
    },
    level(S.silver, 'Points for Silver', DEFAULT_LEVEL_THRESHOLDS.SILVER, 20),
    level(S.gold, 'Points for Gold', DEFAULT_LEVEL_THRESHOLDS.GOLD, 21),
    level(S.platinum, 'Points for Platinum', DEFAULT_LEVEL_THRESHOLDS.PLATINUM, 22),
  ],
  migrations: ['20261106000100_points'],
  tables: ['points_ledger'],
  events: {
    emits: ['points.awarded', 'points.level_changed'],
    handles: [
      'intro.accepted',
      'intro.confirmed',
      'testimonial.approved',
      'user.profile_updated',
      'report.resolved',
    ],
  },
  messageTemplates: [
    {
      key: 'points.level_up',
      channel: 'IN_APP',
      locale: 'en',
      subject: 'You reached {{level}}',
      bodyText: 'Congratulations! You have {{points}} points and reached the {{level}} level.',
      variables: ['level', 'points'],
    },
  ],
});
