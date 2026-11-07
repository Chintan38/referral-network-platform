/** Points, levels, achievements, testimonials and group spaces. */

import type { PersonSummary } from './people.js';

/** What a ledger entry was for. Values are configurable in the points settings. */
export const POINT_RULES = [
  'INTRO_ACCEPTED',
  'INTRO_GIVEN',
  'BUSINESS_CLOSED',
  'TESTIMONIAL_RECEIVED',
  'PROFILE_COMPLETE',
  'MONTHLY_STREAK',
  'SPAM_REPORT_UPHELD',
  'ADMIN_ADJUSTMENT',
  'REVERSAL',
] as const;
export type PointRule = (typeof POINT_RULES)[number];

export const POINT_RULE_LABELS: Record<PointRule, string> = {
  INTRO_ACCEPTED: 'Accepted an introduction request',
  INTRO_GIVEN: 'Introduction confirmed by both members',
  BUSINESS_CLOSED: 'Business closed through your introduction',
  TESTIMONIAL_RECEIVED: 'Testimonial received',
  PROFILE_COMPLETE: 'Profile completed',
  MONTHLY_STREAK: 'Active two months in a row',
  SPAM_REPORT_UPHELD: 'Spam report upheld',
  ADMIN_ADJUSTMENT: 'Adjusted by an admin',
  REVERSAL: 'Points reversed by an admin',
};

export const LEVELS = ['BRONZE', 'SILVER', 'GOLD', 'PLATINUM'] as const;
export type Level = (typeof LEVELS)[number];

export const LEVEL_LABELS: Record<Level, string> = {
  BRONZE: 'Bronze',
  SILVER: 'Silver',
  GOLD: 'Gold',
  PLATINUM: 'Platinum',
};

/**
 * What each activity is worth by default (spec values). Admins change them in the points
 * settings. The platform is free; points are how members are rewarded for referrals.
 */
export const DEFAULT_POINT_VALUES = {
  INTRO_ACCEPTED: 5,
  INTRO_GIVEN: 10,
  BUSINESS_CLOSED: 50,
  TESTIMONIAL_RECEIVED: 20,
  PROFILE_COMPLETE: 10,
  MONTHLY_STREAK: 5,
  SPAM_REPORT_UPHELD: -20,
} as const;

/** Points needed for each level. Defaults; admins can change them in the points settings. */
export const DEFAULT_LEVEL_THRESHOLDS: Record<Level, number> = {
  BRONZE: 0,
  SILVER: 100,
  GOLD: 300,
  PLATINUM: 700,
};

/** The level for a points total, given the thresholds. */
export function levelFor(points: number, thresholds: Record<Level, number>): Level {
  let level: Level = 'BRONZE';
  for (const candidate of LEVELS) if (points >= thresholds[candidate]) level = candidate;
  return level;
}

export const ACHIEVEMENTS = [
  'FIRST_INTRO',
  'CONNECTOR',
  'DEAL_MAKER',
  'TRUSTED',
  'CONSISTENT',
] as const;
export type Achievement = (typeof ACHIEVEMENTS)[number];

export const ACHIEVEMENT_INFO: Record<Achievement, { label: string; description: string }> = {
  FIRST_INTRO: { label: 'First introduction', description: 'Made a first confirmed introduction' },
  CONNECTOR: { label: 'Connector', description: '10 confirmed introductions' },
  DEAL_MAKER: { label: 'Deal maker', description: 'An introduction closed business' },
  TRUSTED: { label: 'Trusted', description: '3 approved testimonials' },
  CONSISTENT: { label: 'Consistent', description: 'Active 3 months in a row' },
};

/** Points of one member, as shown on profiles and cards. */
export interface PointsSummary {
  points: number;
  monthlyPoints: number;
  level: Level;
}

/** GET /v1/points/me */
export interface MyPoints extends PointsSummary {
  /** Points of the next level, or null at the top level. */
  nextLevel: { level: Level; points: number } | null;
  achievements: Achievement[];
  rankInCity: number | null;
  /** Points per rule, for the "points by activity" chart. */
  byRule: Array<{ rule: PointRule; points: number }>;
  /** What each activity is worth right now. */
  rules: Array<{ rule: PointRule; points: number }>;
}

/** Item of GET /v1/points/history */
export interface PointsEntryView {
  id: string;
  rule: PointRule;
  points: number;
  note: string | null;
  /** The other member involved, if any (the asker for an introduction). */
  counterpart: PersonSummary | null;
  /** True when an admin reversed this entry. */
  reversed: boolean;
  createdAt: string;
}

export const TESTIMONIAL_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type TestimonialStatus = (typeof TESTIMONIAL_STATUSES)[number];

/** A testimonial: the asker thanks the member who made the introduction. */
export interface TestimonialView {
  id: string;
  introductionId: string;
  author: PersonSummary;
  subject: PersonSummary;
  rating: number;
  text: string;
  /** Rupees; shown only with the subject's approval of the testimonial. */
  dealValue: number | null;
  status: TestimonialStatus;
  featured: boolean;
  createdAt: string;
  approvedAt: string | null;
}

export interface RatingSummary {
  count: number;
  /** Average of approved testimonials, one decimal; null without testimonials. */
  average: number | null;
}

/** An announcement in a group space, for the whole group, a city or a chapter. */
export interface AnnouncementView {
  id: string;
  groupId: string;
  cityName: string | null;
  chapterName: string | null;
  title: string;
  body: string;
  pinned: boolean;
  author: PersonSummary;
  createdAt: string;
}

/** GET /v1/groups/:id */
export interface GroupSpaceView {
  id: string;
  name: string;
  website: string | null;
  logoUrl: string | null;
  verifiedMembers: number;
  /** The viewer is a verified member (or an admin) and can read announcements. */
  canRead: boolean;
  /** The viewer can post announcements. */
  canPost: boolean;
  myMembership: { status: 'PENDING' | 'VERIFIED' | 'REJECTED'; chapterName: string | null } | null;
  cities: Array<{
    id: string;
    name: string;
    chapters: Array<{ id: string; name: string; verifiedMembers: number }>;
  }>;
}
