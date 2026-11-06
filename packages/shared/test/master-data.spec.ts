import { describe, expect, it } from 'vitest';
import { normalizeCompanyName, slugify } from '../src/index.js';

describe('normalizeCompanyName', () => {
  it('maps the spellings of one company to the same text', () => {
    const forms = ['L&T', 'L & T', 'L and T', 'l.and.t', '  L AND  T  Ltd. '];
    expect(new Set(forms.map(normalizeCompanyName))).toEqual(new Set(['l and t']));
    expect(normalizeCompanyName('Larsen & Toubro Limited')).toBe('larsen and toubro');
    expect(normalizeCompanyName('Larsen and Toubro Pvt. Ltd.')).toBe('larsen and toubro');
  });

  it('removes accents and punctuation but keeps digits', () => {
    expect(normalizeCompanyName('Nestlé India')).toBe('nestle india');
    expect(normalizeCompanyName('3M (India)')).toBe('3m india');
  });

  it('never strips a name down to nothing', () => {
    expect(normalizeCompanyName('Company')).toBe('company');
    expect(normalizeCompanyName('Private Limited')).toBe('private');
  });
});

describe('slugify', () => {
  it('builds URL-safe slugs', () => {
    expect(slugify('Larsen & Toubro Ltd')).toBe('larsen-and-toubro');
    expect(slugify('Tata Consultancy Services')).toBe('tata-consultancy-services');
  });
});
