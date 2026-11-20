/** People: profile views, social links, group badges and the user's own companies. */

import type { LookupItem } from './master-data.js';
import type { Achievement, Level, RatingSummary } from './points.js';

export const SOCIAL_PLATFORMS = [
  'LINKEDIN',
  'FACEBOOK',
  'INSTAGRAM',
  'YOUTUBE',
  'X',
  'WEBSITE',
  'WHATSAPP_BUSINESS',
  'GOOGLE_MAPS',
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export const SOCIAL_PLATFORM_LABELS: Record<SocialPlatform, string> = {
  LINKEDIN: 'LinkedIn',
  FACEBOOK: 'Facebook',
  INSTAGRAM: 'Instagram',
  YOUTUBE: 'YouTube',
  X: 'X',
  WEBSITE: 'Website',
  WHATSAPP_BUSINESS: 'WhatsApp Business',
  GOOGLE_MAPS: 'Google Maps',
};

/** PUBLIC: anyone who can see the profile. AFTER_CONNECT: only people connected to the owner. */
export const LINK_VISIBILITIES = ['PUBLIC', 'AFTER_CONNECT'] as const;
export type LinkVisibility = (typeof LINK_VISIBILITIES)[number];

export interface SocialLink {
  platform: SocialPlatform;
  url: string;
  visibility: LinkVisibility;
}

export const MEMBERSHIP_STATUSES = ['PENDING', 'VERIFIED', 'REJECTED'] as const;
export type MembershipStatusValue = (typeof MEMBERSHIP_STATUSES)[number];

/** A business group membership as shown on a profile. */
export interface GroupBadge {
  groupId: string;
  groupName: string;
  /** Shown only on verified badges. */
  logoUrl: string | null;
  cityName: string | null;
  chapterName: string | null;
  /** True only after an admin confirmed the membership. */
  verified: boolean;
}

/** The smallest public description of a person. Never contains email or phone. */
export interface PersonSummary {
  userId: string;
  /** Full name, or "Member" when the person has not added one. */
  name: string;
  designation: string | null;
  companyName: string | null;
  cityName: string | null;
  photoUrl: string | null;
}

/** Referral totals shown on every profile. Values are in rupees. */
export interface MemberStats {
  points: number;
  /** Introductions this member made for others (requests they accepted). */
  referralsGiven: number;
  /** Introductions other members made for this member. */
  referralsReceived: number;
  /** Business closed through introductions this member made. */
  businessGiven: number;
  businessGivenCount: number;
  /** Business this member closed through introductions they received. */
  businessReceived: number;
  businessReceivedCount: number;
}

export const EMPTY_MEMBER_STATS: MemberStats = {
  points: 0,
  referralsGiven: 0,
  referralsReceived: 0,
  businessGiven: 0,
  businessGivenCount: 0,
  businessReceived: 0,
  businessReceivedCount: 0,
};

/** A company on a member's business profile. */
export interface PersonCompany {
  name: string;
  designation: string | null;
  logoUrl: string | null;
  isPrimary: boolean;
}

export const MEMBER_CONNECTION_STATUSES = ['PENDING', 'ACCEPTED', 'DECLINED'] as const;
export type MemberConnectionStatus = (typeof MEMBER_CONNECTION_STATUSES)[number];

/** The viewer's connection request with this person, if any. */
export interface MemberConnectionState {
  id: string;
  status: MemberConnectionStatus;
  /** SENT: the viewer asked. RECEIVED: the other person asked the viewer. */
  direction: 'SENT' | 'RECEIVED';
}

/** GET /v1/people/:id */
export interface PersonProfileView extends PersonSummary {
  bio: string | null;
  languages: string[];
  categories: LookupItem[];
  companies: PersonCompany[];
  badges: GroupBadge[];
  socialLinks: SocialLink[];
  stats: MemberStats;
  /** An admin verified this member. */
  verified: boolean;
  level: Level;
  achievements: Achievement[];
  rating: RatingSummary;
  memberConnection: MemberConnectionState | null;
  /** Connected members, or members introduced to each other through an ask. */
  connected: boolean;
  isMe: boolean;
}

/** Item of GET /v1/people (the member directory) and of ask suggestions. */
export interface MemberCard extends PersonSummary {
  categories: LookupItem[];
  badges: GroupBadge[];
  points: number;
  level: Level;
  verified: boolean;
}

/** GET /v1/people */
export interface MemberSearchResult {
  items: MemberCard[];
  page: number;
  pageSize: number;
  total: number;
  /**
   * With ?categoryId=: how many members know someone in that category (their connections).
   * Who they know stays private; post an ask to reach them.
   */
  connectionsInCategory: number | null;
}

/** Item of GET /v1/member-connections */
export interface MemberConnectionView {
  id: string;
  status: MemberConnectionStatus;
  direction: 'SENT' | 'RECEIVED';
  message: string | null;
  other: PersonSummary;
  createdAt: string;
  respondedAt: string | null;
}

/** Item of GET /v1/me/companies */
export interface MyCompany {
  id: string;
  companyId: string;
  name: string;
  isVerified: boolean;
  designation: string | null;
  isPrimary: boolean;
  logoUrl: string | null;
}

/** Item of GET /v1/me/memberships */
export interface MyMembership {
  id: string;
  groupId: string;
  groupName: string;
  groupLogoUrl: string | null;
  cityName: string | null;
  chapterId: string | null;
  chapterName: string | null;
  memberNumber: string | null;
  joinYear: number | null;
  status: MembershipStatusValue;
  createdAt: string;
}
