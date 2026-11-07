import { levelFor, DEFAULT_LEVEL_THRESHOLDS } from '@rnp/shared';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AchievementBadges, LevelBadge, Stars } from '@/components/points-bits';

describe('points display', () => {
  it('names the level and the stars for screen readers', () => {
    render(
      <>
        <LevelBadge level="GOLD" />
        <Stars rating={4} />
      </>,
    );
    expect(screen.getByText('Gold')).toBeInTheDocument();
    expect(screen.getByLabelText('4 out of 5 stars')).toBeInTheDocument();
  });

  it('lists achievements with their meaning', () => {
    render(<AchievementBadges achievements={['FIRST_INTRO', 'DEAL_MAKER']} />);
    expect(screen.getByText('First introduction')).toHaveAttribute(
      'title',
      'Made a first confirmed introduction',
    );
    expect(screen.getByText('Deal maker')).toBeInTheDocument();
  });

  it('picks the highest level reached', () => {
    expect(levelFor(0, DEFAULT_LEVEL_THRESHOLDS)).toBe('BRONZE');
    expect(levelFor(100, DEFAULT_LEVEL_THRESHOLDS)).toBe('SILVER');
    expect(levelFor(699, DEFAULT_LEVEL_THRESHOLDS)).toBe('GOLD');
    expect(levelFor(5000, DEFAULT_LEVEL_THRESHOLDS)).toBe('PLATINUM');
  });
});
