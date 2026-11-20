/** Admin tools: reports and moderation, announcements, support tickets, stats, master data. */

import type { CityItem, LookupItem } from './master-data.js';
import type { PersonSummary } from './people.js';

/** Content members can report; each type is registered by the module that owns it. */
export const REPORT_TARGET_TYPES = [
  'ASK',
  'MESSAGE',
  'TESTIMONIAL',
  'BROWSE_LISTING',
  'MEMBER',
  'CARD',
] as const;
export type ReportTargetType = (typeof REPORT_TARGET_TYPES)[number];

export const REPORT_REASONS = ['SPAM', 'ABUSE', 'FAKE', 'PRIVACY', 'OTHER'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  SPAM: 'Spam or advertising',
  ABUSE: 'Abusive or offensive',
  FAKE: 'Fake or misleading',
  PRIVACY: 'Shares private information',
  OTHER: 'Something else',
};

export const REPORT_STATUSES = ['OPEN', 'UPHELD', 'DISMISSED'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

/** Content as a moderator sees it. Never includes contact details of a Give. */
export interface ModerationItemView {
  type: string;
  typeLabel: string;
  id: string;
  owner: PersonSummary | null;
  title: string;
  text: string;
  href: string | null;
  visible: boolean;
}

/** Item of GET /v1/admin/reports */
export interface ReportView {
  id: string;
  targetType: string;
  targetId: string;
  reason: ReportReason;
  details: string | null;
  status: ReportStatus;
  reporter: PersonSummary;
  /** Null when the content no longer exists. */
  target: ModerationItemView | null;
  /** Open reports about the same content, this one included. */
  openReportsOnTarget: number;
  resolutionNote: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

/** Banner shown to every member while it is current. */
export interface PlatformAnnouncementView {
  id: string;
  title: string;
  body: string;
  important: boolean;
  startsAt: string;
  endsAt: string | null;
  createdAt: string;
}

export const TICKET_CATEGORIES = [
  'ACCOUNT',
  'INTRODUCTIONS',
  'GROUPS',
  'TECHNICAL',
  'OTHER',
] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

export const TICKET_CATEGORY_LABELS: Record<TicketCategory, string> = {
  ACCOUNT: 'My account',
  INTRODUCTIONS: 'Asks and introductions',
  GROUPS: 'Business groups',
  TECHNICAL: 'Something does not work',
  OTHER: 'Something else',
};

export const TICKET_STATUSES = ['OPEN', 'ANSWERED', 'CLOSED'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export interface SupportMessageView {
  id: string;
  body: string;
  fromStaff: boolean;
  /** Admins are shown as the support team to members. */
  authorName: string;
  createdAt: string;
}

export interface SupportTicketView {
  id: string;
  subject: string;
  category: TicketCategory;
  status: TicketStatus;
  member: PersonSummary;
  lastMessageAt: string;
  createdAt: string;
  closedAt: string | null;
}

export interface SupportTicketDetail extends SupportTicketView {
  messages: SupportMessageView[];
}

/** GET /v1/admin/stats */
export interface AdminStats {
  users: {
    total: number;
    active: number;
    pendingApproval: number;
    blocked: number;
    newLast30Days: number;
    activeLast30Days: number;
    verified: number;
  };
  network: {
    asks: number;
    openAsks: number;
    asksLast30Days: number;
    /** Share of asks that reached at least one member, 0..1. */
    matchRate: number | null;
    introductions: number;
    /** Share of introductions the asker marked as done or business closed, 0..1. */
    successRate: number | null;
  } | null;
  moderation: { openReports: number };
  support: { openTickets: number };
}

/** Item of GET /v1/admin/master/companies */
export interface CompanyAdminView {
  id: string;
  name: string;
  isVerified: boolean;
  industry: LookupItem | null;
  city: CityItem | null;
  website: string | null;
  aliases: Array<{ id: string; alias: string }>;
  /** Members who list this company on their profile. */
  members: number;
  mergedInto: LookupItem | null;
  createdAt: string;
}

/** Lookup lists admins can edit. */
export const LOOKUP_KINDS = [
  'industries',
  'departments',
  'seniority-levels',
  'cities',
  'categories',
] as const;
export type LookupKind = (typeof LOOKUP_KINDS)[number];
