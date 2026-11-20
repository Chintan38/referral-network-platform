import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  cardOrderInputSchema,
  cardOrderReference,
  orderAmountPaise,
  proChanges,
  sanitizeCardCss,
  THEME_PALETTES,
  validateCardTheme,
  type CardTheme,
} from '../src/index.js';

const classic = JSON.parse(
  readFileSync(join(__dirname, '../../../apps/api/src/modules/cards/themes/classic.json'), 'utf8'),
).theme as CardTheme;

describe('what the free plan may change', () => {
  it('allows colours, fonts, buttons, corners, avatar and sections', () => {
    const edited = structuredClone(classic);
    edited.tokens.colors = { ...THEME_PALETTES[1]!.colors };
    edited.tokens.fonts.heading = 'Poppins';
    edited.tokens.buttonStyle = 'pill';
    edited.tokens.radius.card = 4;
    edited.header.avatarShape = 'hex';
    edited.layout.sections = [...edited.layout.sections].reverse();
    expect(proChanges(classic, edited)).toEqual([]);
  });

  it('names each Pro feature that was changed', () => {
    const edited = structuredClone(classic);
    edited.layout.type = 'tabs';
    edited.effects.tilt = 0.5;
    edited.custom = { css: '.crd-name{color:red}' };
    edited.header.bannerHeight = 'large';
    expect(proChanges(classic, edited)).toEqual([
      'Layout type',
      'Header cover, logo and banner',
      'Effects and animation',
      'Custom CSS',
    ]);
  });

  it('ignores key order and empty custom CSS', () => {
    const edited = JSON.parse(JSON.stringify(classic)) as CardTheme;
    edited.effects = Object.fromEntries(
      Object.entries(edited.effects).reverse(),
    ) as CardTheme['effects'];
    edited.custom = { css: '   ' };
    expect(proChanges(classic, edited)).toEqual([]);
  });

  it('offers only valid palettes', () => {
    for (const palette of THEME_PALETTES) {
      const t = structuredClone(classic);
      t.tokens.colors = palette.colors;
      expect(validateCardTheme(t).ok).toBe(true);
    }
  });
});

describe('physical card orders', () => {
  const base = {
    kind: 'NFC',
    quantity: 1,
    design: { source: 'card-theme', nameOnCard: 'Asha Mehta' },
    shipping: {
      name: 'Asha',
      phone: '+91 98250 12345',
      line1: '12 Alkapuri',
      city: 'Vadodara',
      state: 'Gujarat',
      pincode: '390007',
    },
  };

  it('validates orders: artwork for uploads, organisation for bulk, PIN codes', () => {
    expect(cardOrderInputSchema.safeParse(base).success).toBe(true);
    const upload = cardOrderInputSchema.safeParse({
      ...base,
      design: { source: 'upload', nameOnCard: 'A B' },
    });
    expect(upload.success).toBe(false);
    const bulk = cardOrderInputSchema.safeParse({ ...base, quantity: 5 });
    expect(bulk.success).toBe(false);
    expect(
      cardOrderInputSchema.safeParse({
        ...base,
        quantity: 5,
        organization: { type: 'company', name: 'Mehta Exports' },
      }).success,
    ).toBe(true);
    expect(
      cardOrderInputSchema.safeParse({ ...base, shipping: { ...base.shipping, pincode: '012345' } })
        .success,
    ).toBe(false);
  });

  it('prices orders with the bulk discount', () => {
    const bulk = { fromQuantity: 10, discountPercent: 10 };
    expect(orderAmountPaise(49900, 9, bulk)).toBe(449100);
    expect(orderAmountPaise(49900, 10, bulk)).toBe(449100);
  });

  it('builds readable order numbers', () => {
    expect(cardOrderReference('3f2a9c10-0000-4000-8000-000000000000', '2026-11-19T10:00:00Z')).toBe(
      'CARD-2026-3F2A9C',
    );
  });
});

describe('custom CSS imports', () => {
  it('removes whole @import statements', () => {
    expect(sanitizeCardCss('@import url(https://x.example/a.css); a{color:red}').trim()).toBe(
      'a{color:red}',
    );
  });
});
