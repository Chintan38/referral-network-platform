import { describe, expect, it } from 'vitest';
import {
  activityScore,
  exactnessScore,
  relationshipScore,
  responseScore,
  scoreMatch,
  strengthOf,
  successScore,
  type ScoreInput,
} from '../../src/modules/network/scoring.js';

const base: ScoreInput = {
  askHasDepartment: true,
  minRank: 50,
  rank: 50,
  relationshipStrength: 3,
  yearsKnown: 2,
  successfulIntroductions: 0,
  responded: 0,
  requested: 0,
  daysSinceLogin: 3,
};

describe('match scoring', () => {
  it('keeps every part and the total between 0 and 1', () => {
    const extremes: ScoreInput[] = [
      { ...base, relationshipStrength: 1, yearsKnown: null, daysSinceLogin: null, requested: 10 },
      {
        ...base,
        relationshipStrength: 5,
        yearsKnown: 40,
        successfulIntroductions: 99,
        responded: 10,
        requested: 10,
      },
    ];
    for (const input of extremes) {
      const score = scoreMatch(input);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(1);
    }
  });

  it('prefers an exact department and the requested level', () => {
    expect(exactnessScore({ askHasDepartment: true, minRank: 50, rank: 50 })).toBe(1);
    expect(exactnessScore({ askHasDepartment: true, minRank: 50, rank: 80 })).toBeLessThan(1);
    expect(exactnessScore({ askHasDepartment: false, minRank: null, rank: 50 })).toBeLessThan(
      exactnessScore({ askHasDepartment: true, minRank: null, rank: 50 }),
    );
  });

  it('rewards close relationships, past successes, responsiveness and recent activity', () => {
    expect(relationshipScore(5, 10)).toBe(1);
    expect(relationshipScore(1, 0)).toBe(0);
    expect(successScore(0)).toBe(0);
    expect(successScore(1)).toBe(0.5);
    expect(successScore(3)).toBe(0.75);
    expect(responseScore(0, 0)).toBe(0.5);
    expect(responseScore(1, 4)).toBe(0.25);
    expect(activityScore(1)).toBeGreaterThan(activityScore(20));
    expect(activityScore(20)).toBeGreaterThan(activityScore(200));
    expect(activityScore(null)).toBeLessThan(activityScore(60));

    const strong = scoreMatch({
      ...base,
      relationshipStrength: 5,
      successfulIntroductions: 4,
      responded: 9,
      requested: 10,
    });
    const weak = scoreMatch({
      ...base,
      relationshipStrength: 1,
      responded: 1,
      requested: 10,
      daysSinceLogin: 120,
    });
    expect(strong).toBeGreaterThan(scoreMatch(base));
    expect(scoreMatch(base)).toBeGreaterThan(weak);
  });

  it('labels strength for guests without exposing scores', () => {
    expect(strengthOf(null)).toBe('none');
    expect(strengthOf(0.3)).toBe('fair');
    expect(strengthOf(0.6)).toBe('good');
    expect(strengthOf(0.9)).toBe('strong');
  });
});
