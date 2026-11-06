import type { MatchStrength } from '@rnp/shared';

/** Everything the score of one (ask, connection) pair depends on. */
export interface ScoreInput {
  /** The ask names a department (the connection is in it, or it would not be a candidate). */
  askHasDepartment: boolean;
  /** Minimum seniority rank of the ask, or null for any level. */
  minRank: number | null;
  /** Seniority rank of the connection. */
  rank: number;
  /** 1 (met once) to 5 (close relationship). */
  relationshipStrength: number;
  yearsKnown: number | null;
  /** Introductions by this holder that ended with an introduction or closed business. */
  successfulIntroductions: number;
  /** Requests the holder answered (accepted or declined). */
  responded: number;
  /** Requests the holder received that are no longer pending. */
  requested: number;
  /** Days since the holder last signed in; null when never. */
  daysSinceLogin: number | null;
}

export const SCORE_WEIGHTS = {
  exactness: 0.3,
  relationship: 0.2,
  success: 0.2,
  response: 0.15,
  activity: 0.15,
} as const;

/** How precisely the connection matches: exact department and the requested level score best. */
export function exactnessScore(input: Pick<ScoreInput, 'askHasDepartment' | 'minRank' | 'rank'>) {
  const department = input.askHasDepartment ? 1 : 0.7;
  const level = input.minRank === null ? 0.9 : input.rank === input.minRank ? 1 : 0.95;
  return department * level;
}

export function relationshipScore(strength: number, yearsKnown: number | null): number {
  const s = (Math.min(Math.max(strength, 1), 5) - 1) / 4;
  const years = Math.min(Math.max(yearsKnown ?? 0, 0), 10) / 10;
  return 0.8 * s + 0.2 * years;
}

/** 0 introductions -> 0, 1 -> 0.5, 3 -> 0.75: early successes count most. */
export function successScore(successfulIntroductions: number): number {
  return 1 - 1 / (1 + Math.max(successfulIntroductions, 0));
}

/** New holders get the benefit of the doubt (0.5). */
export function responseScore(responded: number, requested: number): number {
  if (requested <= 0) return 0.5;
  return Math.min(responded / requested, 1);
}

export function activityScore(daysSinceLogin: number | null): number {
  if (daysSinceLogin === null) return 0.2;
  if (daysSinceLogin <= 7) return 1;
  if (daysSinceLogin <= 30) return 0.7;
  if (daysSinceLogin <= 90) return 0.4;
  return 0.1;
}

/** Score between 0 and 1. Higher-scoring holders are asked first. */
export function scoreMatch(input: ScoreInput): number {
  const w = SCORE_WEIGHTS;
  const score =
    w.exactness * exactnessScore(input) +
    w.relationship * relationshipScore(input.relationshipStrength, input.yearsKnown) +
    w.success * successScore(input.successfulIntroductions) +
    w.response * responseScore(input.responded, input.requested) +
    w.activity * activityScore(input.daysSinceLogin);
  return Math.round(score * 1000) / 1000;
}

/** Label shown to guests in the Magic Ask box instead of names or scores. */
export function strengthOf(bestScore: number | null): MatchStrength {
  if (bestScore === null) return 'none';
  if (bestScore >= 0.7) return 'strong';
  if (bestScore >= 0.5) return 'good';
  return 'fair';
}
