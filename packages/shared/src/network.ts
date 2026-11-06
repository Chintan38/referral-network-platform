/** Network: connections (Gives), asks, matches, introductions, chat and the Magic Ask box. */

import type { CityItem, LookupItem, SeniorityLevelItem } from './master-data.js';
import type { PersonSummary } from './people.js';

/** MATCHING: used to answer asks. PRIVATE: kept for the owner only, never matched. */
export const CONNECTION_VISIBILITIES = ['MATCHING', 'PRIVATE'] as const;
export type ConnectionVisibility = (typeof CONNECTION_VISIBILITIES)[number];

/** Urgency of an ask, from 1 (whenever possible) to 5 (very urgent). */
export const URGENCIES = [1, 2, 3, 4, 5] as const;
export type Urgency = (typeof URGENCIES)[number];
export const DEFAULT_URGENCY: Urgency = 3;

export const URGENCY_LABELS: Record<Urgency, string> = {
  1: 'Whenever possible',
  2: 'Low',
  3: 'Normal',
  4: 'High',
  5: 'Very urgent',
};

/** PUBLIC: listed in the public ask search. NETWORK: only matched holders see it. */
export const ASK_VISIBILITIES = ['PUBLIC', 'NETWORK'] as const;
export type AskVisibility = (typeof ASK_VISIBILITIES)[number];

export const ASK_STATUSES = ['OPEN', 'MATCHED', 'CLOSED', 'EXPIRED'] as const;
export type AskStatus = (typeof ASK_STATUSES)[number];

export const MATCH_STATUSES = ['PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'WITHDRAWN'] as const;
export type MatchStatus = (typeof MATCH_STATUSES)[number];

export const OUTCOMES = ['INTRO_DONE', 'BUSINESS_CLOSED', 'NO_RESULT'] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const OUTCOME_LABELS: Record<Outcome, string> = {
  INTRO_DONE: 'Introduction done',
  BUSINESS_CLOSED: 'Business closed',
  NO_RESULT: 'Nothing came of it',
};

export type MatchStrength = 'none' | 'fair' | 'good' | 'strong';

/**
 * Who an ask is looking for, or who a connection is. An ask names a company, a business
 * category or both; a connection always has a company.
 */
export interface TargetView {
  company: LookupItem | null;
  category: LookupItem | null;
  city: CityItem | null;
  department: LookupItem | null;
  seniorityLevel: SeniorityLevelItem | null;
}

/**
 * A connection as its owner sees it. The contact name and phone are stored encrypted. Only the
 * owner gets the name back; the phone is never returned, only whether it was added.
 */
export interface ConnectionView extends TargetView {
  id: string;
  company: LookupItem;
  /** Decrypted for the owner only. Never part of any other response. */
  contactName: string | null;
  designation: string | null;
  address: string | null;
  branch: string | null;
  yearsKnown: number | null;
  relationshipStrength: number;
  notes: string | null;
  visibility: ConnectionVisibility;
  hasContactName: boolean;
  hasContactPhone: boolean;
  consentRecordedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MatchCounts {
  pending: number;
  accepted: number;
  declined: number;
  expired: number;
  total: number;
}

/** An ask as its owner sees it. Holders who have not accepted stay anonymous. */
export interface AskView extends TargetView {
  id: string;
  purpose: string;
  urgency: Urgency;
  visibility: AskVisibility;
  status: AskStatus;
  source: 'DIRECT' | 'MAGIC_ASK';
  expiresAt: string;
  closedAt: string | null;
  createdAt: string;
  matches: MatchCounts;
}

export interface AskDetail extends AskView {
  introductions: IntroductionView[];
}

/** Item of the public ask search. The asker is shown only to signed-in members. */
export interface PublicAskView extends TargetView {
  id: string;
  purpose: string;
  urgency: Urgency;
  createdAt: string;
  expiresAt: string;
  asker: PersonSummary | null;
}

/** A request to a holder: "can you introduce this member to someone you know?" */
export interface MatchRequestView {
  id: string;
  status: MatchStatus;
  createdAt: string;
  respondedAt: string | null;
  introductionId: string | null;
  ask: TargetView & {
    id: string;
    purpose: string;
    urgency: Urgency;
    expiresAt: string;
    status: AskStatus;
  };
  asker: PersonSummary;
  /** The holder's own connection that matched (no contact details). */
  connection: TargetView & { id: string; company: LookupItem };
}

export interface OutcomeView {
  outcome: Outcome;
  dealValue: number | null;
  feedback: string | null;
  markedAt: string;
}

export interface IntroductionView {
  id: string;
  askId: string;
  role: 'ASKER' | 'HOLDER';
  status: 'ACTIVE' | 'CLOSED';
  target: TargetView;
  purpose: string;
  other: PersonSummary;
  myOutcome: OutcomeView | null;
  otherOutcome: OutcomeView | null;
  unreadCount: number;
  lastMessage: { body: string; createdAt: string; mine: boolean } | null;
  createdAt: string;
  closedAt: string | null;
}

export interface MessageView {
  id: string;
  body: string;
  mine: boolean;
  createdAt: string;
  readAt: string | null;
}

/** GET /v1/network/summary */
export interface NetworkSummary {
  connections: number;
  minConnectionsToAsk: number;
  canAsk: boolean;
  openAsks: number;
  pendingRequests: number;
  activeIntroductions: number;
  unreadMessages: number;
}

/** POST /v1/public/magic-ask */
export interface MagicAskResult {
  query: string;
  parsed: TargetView | null;
  matchCount: number;
  strength: MatchStrength;
  /** Keep this and send it to POST /v1/magic-ask/claim after signing in. */
  claimToken: string | null;
  claimExpiresAt: string | null;
}

/** POST /v1/magic-ask/claim */
export interface MagicAskClaimResult {
  status: 'CREATED' | 'NEEDS_CONNECTIONS';
  ask: AskView | null;
  required: number;
  current: number;
}

export interface LeaderboardEntry {
  rank: number;
  person: PersonSummary;
  points: number;
  introductions: number;
}

/**
 * Points members earn for sharing referrals. The platform is free; points are the reward.
 * Defaults; admins can change them in the network settings.
 */
export const DEFAULT_POINTS = {
  /** A member accepted a request and made an introduction. */
  perReferral: 10,
  /** Business was closed through an introduction the member made. */
  perBusinessClosed: 25,
  /** A connection added that can answer asks. */
  perConnection: 1,
} as const;
