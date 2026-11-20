/**
 * Public service interfaces between feature modules.
 *
 * A module never imports another module's files or reads its tables. When it needs data owned
 * by another module it injects one of these tokens; the owning module provides the
 * implementation from its global Nest module. The architecture test allows imports from this
 * folder only.
 */
import type {
  Achievement,
  BusinessGroupView,
  CompanySummary,
  GroupBadge,
  LookupItem,
  MasterLookups,
  MemberStats,
  Outcome,
  PersonCompany,
  PersonSummary,
  PointsSummary,
  RatingSummary,
} from '@rnp/shared';

export const MASTER_DATA = Symbol.for('rnp.contracts.MasterDataReader');

export interface CompanyRef extends LookupItem {
  slug: string;
  isVerified: boolean;
}

/** Read access to master data. Implemented by the masterdata module. */
export interface MasterDataReader {
  /** All lookup lists. Cached for a short time; safe to call per request. */
  lookups(): Promise<MasterLookups>;
  searchCompanies(query: string, limit?: number): Promise<CompanySummary[]>;
  /** The live company for an id, following merges. Null when unknown or deleted. */
  resolveCompany(companyId: string): Promise<CompanyRef | null>;
  /** The company and every company merged into it (directly or through other merges). */
  companyFamily(companyId: string): Promise<string[]>;
  companies(companyIds: string[]): Promise<Map<string, CompanyRef>>;
  /** Primary company of each user that has one. */
  primaryCompanies(userIds: string[]): Promise<Map<string, CompanyRef>>;
  /** Group badges (pending and verified memberships) of each user. */
  badges(userIds: string[]): Promise<Map<string, GroupBadge[]>>;
  /** Users with a verified membership of the group, optionally of one city or chapter. */
  verifiedMembersOf(
    groupId: string,
    scope?: { cityId?: string; chapterId?: string },
  ): Promise<string[]>;
  /** Business categories each user works with. */
  categoriesOf(userIds: string[]): Promise<Map<string, LookupItem[]>>;
  /** Users who work at any of the companies (or companies merged into them). */
  membersOfCompanies(companyIds: string[], limit: number): Promise<string[]>;
  /** Users who list the category on their profile. */
  membersInCategory(categoryId: string, limit: number): Promise<string[]>;
  /** The companies on each user's business profile, primary first. */
  businessProfiles(userIds: string[]): Promise<Map<string, PersonCompany[]>>;
  /** Users who work at a company of the industry. */
  membersInIndustry(industryId: string, limit: number): Promise<string[]>;
  /** A group with its cities and chapters and verified member counts; null when unknown. */
  groupOverview(groupId: string): Promise<GroupOverview | null>;
  /** The user's memberships (any status). */
  membershipsOf(userId: string): Promise<MembershipRef[]>;
}

export interface GroupOverview {
  group: BusinessGroupView;
  verifiedMembers: number;
  /** Verified members per chapter id. */
  chapterMembers: Map<string, number>;
}

export interface MembershipRef {
  groupId: string;
  chapterId: string | null;
  cityId: string | null;
  chapterName: string | null;
  status: 'PENDING' | 'VERIFIED' | 'REJECTED';
}

export const PROFILE_DIRECTORY = Symbol.for('rnp.contracts.ProfileDirectory');

/** Display data for people. Implemented by the profiles module. */
export interface ProfileDirectory {
  /** Summaries of active and pending users; erased users are missing from the map. */
  summaries(userIds: string[]): Promise<Map<string, PersonSummary>>;
}

export const NETWORK_RELATIONS = Symbol.for('rnp.contracts.NetworkRelations');

/** Relationship facts from the network module. */
export type ReferralStats = Omit<MemberStats, 'points'>;

/** What other modules may know about an introduction. Never includes messages or contacts. */
export interface IntroductionFacts {
  id: string;
  askId: string;
  askerId: string;
  holderId: string;
  askerOutcome: Outcome | null;
  holderOutcome: Outcome | null;
  /** The asker's deal value, or the holder's when the asker gave none. */
  dealValue: number | null;
  createdAt: Date;
}

export interface NetworkPlatformStats {
  asks: number;
  openAsks: number;
  asksLast30Days: number;
  matchRate: number | null;
  introductions: number;
  successRate: number | null;
}

export interface ListedContact {
  id: string;
  name: string;
  companyName: string;
  category: string | null;
  holderId: string;
}

export interface NetworkRelations {
  /** The two users share an introduction (they have been connected through the platform). */
  areConnected(userA: string, userB: string): Promise<boolean>;
  /** Referral and business totals of each user. Users without activity get zeros. */
  memberStats(userIds: string[]): Promise<Map<string, ReferralStats>>;
  /** How many members know someone in the business category (counts only, never who). */
  holdersInCategory(categoryId: string): Promise<number>;
  introduction(introductionId: string): Promise<IntroductionFacts | null>;
  /**
   * Connections their owners listed on Browse (with the contact's consent), matching the text
   * (contact name) or companies, and the category. Only name, company and category.
   */
  listedContacts(query: {
    text?: string;
    companyIds: string[];
    categoryId?: string;
    limit: number;
  }): Promise<ListedContact[]>;
  /** Platform-wide counts for the admin overview (no member data). */
  platformStats(): Promise<NetworkPlatformStats>;
  /** All introductions in id order, a page at a time (for rebuilding the points ledger). */
  introductionsAfter(afterId: string | null, limit: number): Promise<IntroductionFacts[]>;
}

export const POINTS_READER = Symbol.for('rnp.contracts.PointsReader');

/** Points of members. Implemented by the points module. */
export interface PointsReader {
  /** Total and monthly points and level of each user (zeros for users without points). */
  summaries(userIds: string[]): Promise<Map<string, PointsSummary>>;
  achievements(userId: string): Promise<Achievement[]>;
}

export const TESTIMONIALS_READER = Symbol.for('rnp.contracts.TestimonialsReader');

/** Approved testimonials. Implemented by the testimonials module. */
export interface TestimonialsReader {
  ratings(userIds: string[]): Promise<Map<string, RatingSummary>>;
  /** The newest approved testimonials about a member, for their digital card. */
  approvedFor(
    userId: string,
    limit: number,
  ): Promise<Array<{ rating: number; text: string; authorName: string }>>;
}

export const PLAN_ENTITLEMENTS = Symbol.for('rnp.contracts.PlanEntitlements');

/**
 * What a member's paid plan unlocks, for example "cards.pro". Implemented by the payments
 * module (Phase 8); optional, so features fall back to permissions and settings without it.
 */
export interface PlanEntitlements {
  has(userId: string, feature: string): Promise<boolean>;
}
