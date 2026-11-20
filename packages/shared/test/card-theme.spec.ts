import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  appointmentSlots,
  buildVCard,
  cardContentSchema,
  cardUsernameProblem,
  sanitizeCardCss,
  scopeCardCss,
  upiPayUrl,
  validateCardTheme,
  videoEmbed,
  type CardTheme,
} from '../src/index.js';

const THEMES_DIR = join(__dirname, '../../../apps/api/src/modules/cards/themes');
const files = readdirSync(THEMES_DIR).filter((f) => f.endsWith('.json'));
const load = (file: string) =>
  JSON.parse(readFileSync(join(THEMES_DIR, file), 'utf8')) as { theme: CardTheme; demo: unknown };

describe('launch themes', () => {
  it('has the 20 launch themes and the festival pack', () => {
    const themes = files.map((f) => load(f).theme);
    const count = (category: string) => themes.filter((t) => t.meta.category === category).length;
    expect(count('general')).toBe(6);
    expect(count('3d')).toBe(6);
    expect(count('service')).toBe(8);
    expect(count('festival')).toBe(3);
  });

  it.each(files)('%s is a valid theme with valid demo content', (file) => {
    const { theme, demo } = load(file);
    const result = validateCardTheme(theme);
    expect(result.ok ? [] : result.errors).toEqual([]);
    expect(theme.meta.id).toBe(file.replace(/\.json$/, ''));
    expect(cardContentSchema.safeParse(demo).success).toBe(true);
  });

  it('offers every layout type somewhere', () => {
    const layouts = new Set(files.map((f) => load(f).theme.layout.type));
    expect([...layouts].sort()).toEqual(
      ['bento', 'cube', 'link-list', 'split', 'stacked', 'story', 'tabs'].sort(),
    );
  });
});

describe('theme validation', () => {
  const base = load('classic.json').theme;

  it('rejects unsafe values and broken structure', () => {
    const bad = structuredClone(base) as unknown as {
      tokens: { colors: Record<string, string> };
      header: { cover: unknown };
      layout: { sections: unknown };
    };
    bad.tokens.colors.primary = 'red; background:url(javascript:alert(1))';
    bad.header.cover = { type: 'image', src: 'javascript:alert(1)' };
    bad.layout.sections = [{ id: 'about', visible: true }];
    const result = validateCardTheme(bad);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join('\n')).toMatch(/tokens\.colors\.primary/);
      expect(result.errors.join('\n')).toMatch(/header\.cover\.src/);
      expect(result.errors.join('\n')).toMatch(/header must be visible/);
    }
  });

  it('requires a 3D effect or scene in 3D themes', () => {
    const flat = structuredClone(base);
    flat.meta.category = '3d';
    const result = validateCardTheme(flat);
    expect(result.ok).toBe(false);
  });
});

describe('custom CSS', () => {
  it('removes anything that could run code or load other resources', () => {
    const css = sanitizeCardCss(
      '@import url(https://evil.example/x.css); a{background:url(javascript:alert(1))} b{behavior:url(x.htc)} c{position: fixed}',
    );
    expect(css).not.toMatch(/@import|javascript|behavior|fixed/);
  });

  it('scopes every rule to the card, including inside media queries', () => {
    const scoped = scopeCardCss(
      'body{color:red} h1, .name{font-weight:800} @media (min-width:600px){p{margin:0}} @font-face{src:x}',
      '.crd-1',
    );
    expect(scoped).toContain('.crd-1{color:red}');
    expect(scoped).toContain('.crd-1 h1, .crd-1 .name{font-weight:800}');
    expect(scoped).toContain('@media (min-width:600px){.crd-1 p{margin:0}}');
    expect(scoped).not.toContain('@font-face');
  });
});

describe('card helpers', () => {
  it('checks card addresses', () => {
    expect(cardUsernameProblem('asha-mehta')).toBeNull();
    expect(cardUsernameProblem('Asha')).toMatch(/lowercase/);
    expect(cardUsernameProblem('admin')).toMatch(/reserved/);
    expect(cardUsernameProblem('a--b')).toMatch(/two hyphens/);
  });

  it('builds UPI links, video embeds and vCards', () => {
    expect(upiPayUrl('asha@okhdfc', 'Asha Mehta')).toBe(
      'upi://pay?pa=asha%40okhdfc&cu=INR&pn=Asha+Mehta',
    );
    expect(videoEmbed('https://youtu.be/ysz5S6PUM-U')).toEqual({
      kind: 'iframe',
      src: 'https://www.youtube-nocookie.com/embed/ysz5S6PUM-U',
    });
    expect(videoEmbed('https://example.com/page')).toBeNull();
    const content = cardContentSchema.parse({
      displayName: 'Asha Mehta',
      companyName: 'Mehta Exports; Ltd',
      contact: { phone: '+91 98250 12345', email: 'asha@example.com' },
    });
    const vcard = buildVCard({ content, url: 'https://x.example/u/asha' });
    expect(vcard).toContain('FN:Asha Mehta');
    expect(vcard).toContain('N:Mehta;Asha;;;');
    expect(vcard).toContain('ORG:Mehta Exports\\; Ltd');
    expect(vcard).toContain('TEL;TYPE=CELL:+91 98250 12345');
  });

  it('lists free appointment slots within working hours', () => {
    const config = { enabled: true, days: [1], start: '10:00', end: '11:30', slotMinutes: 30 };
    expect(appointmentSlots(config, 1, ['10:30'])).toEqual(['10:00', '11:00']);
    expect(appointmentSlots(config, 0, [])).toEqual([]);
  });
});
