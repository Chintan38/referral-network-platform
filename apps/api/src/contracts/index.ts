/**
 * Public service interfaces between feature modules.
 *
 * A module never imports another module's files or reads its tables. When it needs data owned
 * by another module it injects one of these tokens; the owning module provides the
 * implementation from its global Nest module. The architecture test allows imports from this
 * folder only.
 */
import type {
  CompanySummary,
  GroupBadge,
  LookupItem,
  MasterLookups,
  MemberStats,
  PersonCompany,
  PersonSummary,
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
  /** Users with a verified membership of the group. */
  verifiedMembersOf(groupId: string): Promise<string[]>;
  /** Business categories each user works with. */
  categoriesOf(userIds: string[]): Promise<Map<string, LookupItem[]>>;
  /** Users who work at any of the companies (or companies merged into them). */
  membersOfCompanies(companyIds: string[], limit: number): Promise<string[]>;
  /** Users who list the category on their profile. */
  membersInCategory(categoryId: string, limit: number): Promise<string[]>;
  /** The companies on each user's business profile, primary first. */
  businessProfiles(userIds: string[]): Promise<Map<string, PersonCompany[]>>;
}

export const PROFILE_DIRECTORY = Symbol.for('rnp.contracts.ProfileDirectory');

/** Display data for people. Implemented by the profiles module. */
export interface ProfileDirectory {
  /** Summaries of active and pending users; erased users are missing from the map. */
  summaries(userIds: string[]): Promise<Map<string, PersonSummary>>;
}

export const NETWORK_RELATIONS = Symbol.for('rnp.contracts.NetworkRelations');

/** Relationship facts from the network module. */
export interface NetworkRelations {
  /** The two users share an introduction (they have been connected through the platform). */
  areConnected(userA: string, userB: string): Promise<boolean>;
  /** Points and referral totals of each user. Users without activity get zeros. */
  memberStats(userIds: string[]): Promise<Map<string, MemberStats>>;
  /** How many members know someone in the business category (counts only, never who). */
  holdersInCategory(categoryId: string): Promise<number>;
}
