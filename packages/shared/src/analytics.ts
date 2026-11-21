/** Analytics: tracked event types, the member dashboard and preferences (weekly report, goals). */

import { z } from 'zod';

/** Append-only event types in analytics_events. */
export const ANALYTICS_EVENT_TYPES = [
  // Digital card
  'card_view',
  'call_tap',
  'whatsapp_tap',
  'sms_tap',
  'email_tap',
  'directions_tap',
  'save_contact',
  'social_link_click',
  'website_click',
  'qr_scan',
  'nfc_tap',
  'card_share',
  'lead_submitted',
  'appointment_booked',
  // Communication
  'message_sent',
  'message_received',
  // Network
  'connection_added',
  'ask_posted',
  'ask_matched',
  'match_received',
  'intro_requested',
  'intro_accepted',
  'intro_declined',
  'intro_completed',
  'referral_given',
  'referral_received',
  'business_closed',
  // Reputation
  'testimonial_received',
  'points_earned',
  'level_changed',
  // Accounts (platform dashboards)
  'user_registered',
  'user_logged_in',
  'user_active',
] as const;
export type AnalyticsEventType = (typeof ANALYTICS_EVENT_TYPES)[number];

/** Card taps counted as "contact actions". */
export const CONTACT_ACTIONS = [
  'call_tap',
  'whatsapp_tap',
  'sms_tap',
  'email_tap',
  'directions_tap',
  'save_contact',
] as const;
export type ContactAction = (typeof CONTACT_ACTIONS)[number];

export const CONTACT_ACTION_LABELS: Record<ContactAction, string> = {
  call_tap: 'Call',
  whatsapp_tap: 'WhatsApp',
  sms_tap: 'SMS',
  email_tap: 'Email',
  directions_tap: 'Directions',
  save_contact: 'Save contact',
};

/** Longest range the dashboard accepts, in days. */
export const ANALYTICS_MAX_RANGE_DAYS = 366;

export const ANALYTICS_PRESETS = [7, 30, 90] as const;

/** Monthly goals a member can set. */
export const GOAL_METRICS = [
  'card_view',
  'contact_actions',
  'lead_submitted',
  'referral_given',
  'points',
] as const;
export type GoalMetric = (typeof GOAL_METRICS)[number];

export const GOAL_LABELS: Record<GoalMetric, string> = {
  card_view: 'Card views',
  contact_actions: 'Contact actions',
  lead_submitted: 'Inquiries',
  referral_given: 'Referrals given',
  points: 'Points',
};

export const analyticsPreferencesSchema = z.object({
  weeklyReport: z.boolean(),
  goals: z
    .array(
      z.object({ metric: z.enum(GOAL_METRICS), target: z.number().int().min(1).max(1_000_000) }),
    )
    .max(GOAL_METRICS.length)
    .refine((list) => new Set(list.map((g) => g.metric)).size === list.length, {
      message: 'one goal per metric',
    }),
});
export type AnalyticsPreferences = z.infer<typeof analyticsPreferencesSchema>;

export interface Kpi {
  key: 'cardViews' | 'contactActions' | 'inquiries' | 'appointments' | 'referrals' | 'points';
  label: string;
  value: number;
  /** Same-length period just before; null without comparison. */
  previous: number | null;
  /** Relative change, for example 0.25 for +25 %; null when the previous value is 0. */
  change: number | null;
}

/** GET /v1/analytics/me/dashboard */
export interface MemberDashboard {
  range: { from: string; to: string; days: number; previousFrom: string; previousTo: string };
  /** When the numbers were computed (they come from rollups refreshed every few minutes). */
  generatedAt: string;
  kpis: Kpi[];
  card: {
    daily: Array<{
      date: string;
      views: number;
      uniqueVisitors: number;
      previousViews: number | null;
    }>;
    actions: Record<ContactAction, number>;
    otherTaps: { social: number; website: number; share: number };
    sources: Record<string, number>;
    devices: Record<string, number>;
    topCities: Array<{ city: string; views: number }>;
    funnel: { views: number; contactActions: number; inquiries: number; appointments: number };
  };
  communication: {
    calls: number;
    whatsapp: number;
    inquiries: number;
    appointments: number;
    messagesSent: number;
    messagesReceived: number;
    /** Average time to reply to the other member in a chat, in seconds; null without replies. */
    averageResponseSeconds: number | null;
  };
  referrals: {
    /** The 12 months up to the end of the range. */
    monthly: Array<{ month: string; given: number; received: number }>;
    given: number;
    received: number;
    funnel: { matched: number; accepted: number; closed: number };
    businessClosed: number;
    /** Total deal value in rupees. */
    businessValue: number;
    /** Introductions that ended well, of those completed (0..1); null when none completed. */
    successRate: number | null;
    /** Members from accepted (double opt-in) introductions, so both agreed to be known. */
    topPartners: Array<{ userId: string; name: string; introductions: number }>;
  };
  points: {
    earned: number;
    daily: Array<{ date: string; points: number }>;
    byActivity: Record<string, number>;
    levelChanges: number;
  };
  network: {
    connectionsAdded: number;
    asksPosted: number;
    asksMatched: number;
    /** Asks that reached at least one member, of asks posted (0..1). */
    matchRate: number | null;
    matchesReceived: number;
    profileCompleteness: { percent: number; missing: string[] };
  };
  insights: {
    /** 0 = Sunday; from card views over the last 90 days. */
    bestDay: number | null;
    /** Hour of day in India time. */
    bestHour: number | null;
    suggestions: Array<{ text: string; href: string }>;
    goals: Array<{ metric: GoalMetric; label: string; target: number; current: number }>;
  };
}

/** GET /v1/analytics/me/preferences */
export interface AnalyticsPreferencesView extends AnalyticsPreferences {
  lastReportAt: string | null;
}

/** YYYY-MM-DD in India time. */
export function istDate(at: Date = new Date()): string {
  return new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

/** Adds days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Days from `from` to `to`, both included. */
export function daysBetween(from: string, to: string): number {
  return (
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
  );
}

/** GET /v1/admin/analytics/overview — platform aggregates only, never contact details. */
export interface AdminAnalyticsOverview {
  range: { from: string; to: string; days: number };
  generatedAt: string;
  users: {
    registered: number;
    /** Members active on the last day of the range. */
    activeLastDay: number;
    averageDailyActive: number;
    /** Distinct members active in the 30 days up to the end of the range. */
    monthlyActive: number;
    /** Average daily active / monthly active (0..1). */
    stickiness: number | null;
    daily: Array<{ date: string; registered: number; active: number }>;
  };
  network: {
    asks: number;
    /** Asks posted in the range that reached at least one member. */
    asksMatched: number;
    matchRate: number | null;
    introductions: number;
    introsCompleted: number;
    /** Completed introductions that went well (0..1). */
    successRate: number | null;
    deals: number;
    /** Rupees. */
    businessValue: number;
    messages: number;
    daily: Array<{ date: string; asks: number; introductions: number; deals: number }>;
  };
  cards: {
    views: number;
    contactActions: number;
    leads: number;
    appointments: number;
    daily: Array<{ date: string; views: number }>;
  };
  engagement: { testimonials: number; points: number; connections: number };
}

export interface GroupReportFigures {
  members: number;
  activeMembers: number;
  asks: number;
  referralsGiven: number;
  referralsReceived: number;
  /** Deals members closed (a deal between two members of the scope counts for each). */
  deals: number;
  businessValue: number;
  cardViews: number;
  leads: number;
  testimonials: number;
  points: number;
}

/** GET /v1/admin/analytics/groups */
export interface AdminGroupReport {
  range: { from: string; to: string; days: number };
  scope: {
    groupId: string;
    groupName: string;
    cityId: string | null;
    cityName: string | null;
    chapterId: string | null;
    chapterName: string | null;
  };
  totals: GroupReportFigures;
  /** One row per chapter in the scope (empty when one chapter is selected). */
  chapters: Array<
    GroupReportFigures & { chapterId: string; chapterName: string; cityName: string }
  >;
}
