import type { MasterLookups } from '@rnp/shared';
import { describe, expect, it } from 'vitest';
import { normalizeText, parseMagicQuery } from '../../src/modules/network/magic-ask.parser.js';
import { REFERENCE_DATA } from '../../src/modules/masterdata/reference-data.js';

const lookups: MasterLookups = {
  industries: REFERENCE_DATA.industries.map((name, i) => ({ id: `i${i}`, name })),
  departments: REFERENCE_DATA.departments.map((name, i) => ({ id: `d${i}`, name })),
  seniorityLevels: REFERENCE_DATA.seniorityLevels.map((level, i) => ({ id: `s${i}`, ...level })),
  cities: [],
  businessCategories: REFERENCE_DATA.businessCategories.map((name, i) => ({ id: `b${i}`, name })),
};

function parse(query: string) {
  const result = parseMagicQuery(query, lookups);
  return {
    department: result.department?.name ?? null,
    level: result.seniorityLevel?.name ?? null,
    company: result.companyText,
  };
}

describe('Magic Ask parser', () => {
  it('reads department, level and company from one sentence', () => {
    expect(parse('Purchase manager or above at L&T')).toEqual({
      department: 'Purchase and Procurement',
      level: 'Manager',
      company: 'l and t',
    });
    expect(parse('Need an intro to the procurement head of Tata Steel')).toEqual({
      department: 'Purchase and Procurement',
      level: 'General Manager or Head',
      company: 'tata steel',
    });
  });

  it('prefers the longest phrase', () => {
    expect(parse('general manager at Infosys').level).toBe('General Manager or Head');
    expect(parse('senior manager, finance, Reliance')).toEqual({
      department: 'Finance and Accounts',
      level: 'Senior Manager',
      company: 'reliance',
    });
    expect(parse('assistant manager HR at Wipro').level).toBe('Assistant Manager');
  });

  it('understands common titles', () => {
    expect(parse('CFO at Bajaj Auto')).toEqual({
      department: null,
      level: 'CXO',
      company: 'bajaj auto',
    });
    expect(parse('VP sales Mahindra')).toEqual({
      department: 'Sales',
      level: 'Director or Vice President',
      company: 'mahindra',
    });
    expect(parse('founder of Zerodha').level).toBe('Owner or Founder');
  });

  it('accepts full master names and plain company names', () => {
    expect(parse('Supply Chain and Logistics at Asian Paints').department).toBe(
      'Supply Chain and Logistics',
    );
    expect(parse('Larsen & Toubro')).toEqual({
      department: null,
      level: null,
      company: 'larsen and toubro',
    });
  });

  it('normalizes text', () => {
    expect(normalizeText('  L&T, Ltd. ')).toBe('l and t ltd');
  });
});
