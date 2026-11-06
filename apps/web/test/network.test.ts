import { beforeEach, describe, expect, it } from 'vitest';
import { clearPendingClaim, readPendingClaim, savePendingClaim } from '@/lib/magic-claim';
import {
  daysFromNow,
  describeTarget,
  formatRupees,
  initials,
  urgencyText,
  urgencyTone,
} from '@/lib/network';

describe('network display helpers', () => {
  const company = { id: 'c', name: 'L&T' };
  const empty = {
    company: null,
    category: null,
    city: null,
    department: null,
    seniorityLevel: null,
  };

  it('describes a target the way members say it', () => {
    expect(
      describeTarget({
        ...empty,
        company,
        department: { id: 'd', name: 'Purchase and Procurement' },
        seniorityLevel: { id: 's', name: 'Manager', rank: 50 },
      }),
    ).toBe('Purchase and Procurement, Manager or above, at L&T');
    expect(describeTarget({ ...empty, company })).toBe('at L&T');
  });

  it('describes asks for a business category and a city', () => {
    const category = { id: 'p', name: 'Pharmacies' };
    const city = { id: 'v', name: 'Vadodara', state: 'Gujarat', country: 'IN' };
    expect(describeTarget({ ...empty, category, city })).toBe('Pharmacies, Vadodara');
    expect(
      describeTarget({ ...empty, category, department: { id: 'd', name: 'Management' } }),
    ).toBe('Management, in Pharmacies');
    expect(describeTarget({ ...empty, company, category })).toBe('at L&T (Pharmacies)');
  });

  it('spells out urgency from 1 to 5', () => {
    expect(urgencyText(1)).toBe('Urgency 1 of 5 · Whenever possible');
    expect(urgencyText(5)).toBe('Urgency 5 of 5 · Very urgent');
    expect(urgencyTone(5)).toBe('danger');
    expect(urgencyTone(3)).toBe('brand');
  });

  it('formats days, rupees and initials', () => {
    const now = new Date('2026-11-01T10:00:00Z');
    expect(daysFromNow('2026-11-01T12:00:00Z', now)).toBe('today');
    expect(daysFromNow('2026-11-02T10:00:00Z', now)).toBe('tomorrow');
    expect(daysFromNow('2026-11-11T10:00:00Z', now)).toBe('in 10 days');
    expect(daysFromNow('2026-10-29T10:00:00Z', now)).toBe('3 days ago');
    expect(formatRupees(150000)).toBe('₹1,50,000');
    expect(initials('Asha  Mehta Shah')).toBe('AM');
  });
});

describe('pending Magic Ask claim', () => {
  beforeEach(() => localStorage.clear());

  it('keeps a claim until it expires or is cleared', () => {
    savePendingClaim({
      token: 'abc',
      query: 'Purchase manager at L&T',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    expect(readPendingClaim()?.query).toBe('Purchase manager at L&T');
    clearPendingClaim();
    expect(readPendingClaim()).toBeNull();

    savePendingClaim({
      token: 'old',
      query: 'q',
      expiresAt: new Date(Date.now() - 1).toISOString(),
    });
    expect(readPendingClaim()).toBeNull();
    expect(localStorage.getItem('rnp.magicAskClaim')).toBeNull();
  });
});
