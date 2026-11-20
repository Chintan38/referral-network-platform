/**
 * The card theme engine contract. Every theme is a JSON document validated by
 * `cardThemeSchema` and drawn by the one card renderer in the web app; no theme has its own
 * page. The API validates themes before storing them, the web app validates before rendering.
 */

import { z } from 'zod';

/** Bumped when the theme JSON format changes incompatibly. */
export const CARD_THEME_SCHEMA_VERSION = 1;

const COLOR =
  /^(#[0-9a-fA-F]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\))$/;
/** A CSS gradient made only of colours, angles and percentages (no url() or other functions). */
const GRADIENT =
  /^(repeating-)?(linear|radial|conic)-gradient\((?:[a-z0-9#%.,\s-]|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(?:,\s*(?:0|1|0?\.\d+)\s*)?\))+\)$/i;
const FONT_FAMILY = /^[A-Za-z0-9 ]{2,40}$/;
const SEMVER = /^\d+\.\d+\.\d+$/;
const KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Same-site paths (/v1/files/…) or https URLs; never javascript: or data: URLs. */
const ASSET_URL = /^(\/[A-Za-z0-9/_.-]*|https:\/\/[^\s"'<>()]+)$/;

const color = z.string().regex(COLOR, 'a hex or rgb()/rgba() colour');
const gradient = z.string().max(400).regex(GRADIENT, 'a CSS linear, radial or conic gradient');
const assetUrl = z.string().max(500).regex(ASSET_URL, 'a /path or an https URL');
const intensity = z.number().min(0).max(1);

export const CARD_THEME_CATEGORIES = ['general', '3d', 'service', 'festival'] as const;
export type CardThemeCategory = (typeof CARD_THEME_CATEGORIES)[number];

export const CARD_SECTIONS = [
  'header',
  'about',
  'contact',
  'services',
  'products',
  'gallery',
  'video',
  'testimonials',
  'badges',
  'social',
  'payment',
  'leadForm',
  'appointment',
  'qr',
] as const;
export type CardSectionId = (typeof CARD_SECTIONS)[number];

export const CARD_LAYOUTS = [
  'stacked',
  'split',
  'bento',
  'tabs',
  'story',
  'link-list',
  'cube',
] as const;
export type CardLayoutType = (typeof CARD_LAYOUTS)[number];

export const BUTTON_STYLES = ['filled', 'outline', 'pill', 'glass', '3d'] as const;
export const AVATAR_SHAPES = ['circle', 'square', 'rounded', 'hex'] as const;
export const BACKGROUND_TYPES = [
  'solid',
  'gradient',
  'image',
  'pattern',
  'animated-gradient',
  'video',
  'particles',
] as const;
export const BACKGROUND_PATTERNS = [
  'dots',
  'grid',
  'diagonal',
  'waves',
  'circuit',
  'paisley',
] as const;
export const THREE_MATERIALS = ['paper', 'plastic', 'metal', 'gold-embossed', 'glass'] as const;

export const cardThemeSchema = z
  .object({
    schemaVersion: z.literal(CARD_THEME_SCHEMA_VERSION),
    /** 1. Identity and catalogue data. */
    meta: z.object({
      id: z.string().min(2).max(60).regex(KEY, 'lowercase words joined by hyphens'),
      name: z.string().min(2).max(60),
      category: z.enum(CARD_THEME_CATEGORIES),
      tags: z.array(z.string().min(2).max(30)).max(12),
      description: z.string().max(300).optional(),
      /** Defaults to the preview the API draws from the tokens. */
      previewImage: assetUrl.nullable(),
      tier: z.enum(['free', 'premium']),
      version: z.string().regex(SEMVER, 'a version such as 1.0.0'),
      author: z.string().min(2).max(80),
    }),
    /** 2. Design tokens. */
    tokens: z.object({
      colors: z.object({
        primary: color,
        secondary: color,
        accent: color,
        background: color,
        surface: color,
        text: color,
        muted: color,
      }),
      gradients: z.object({ hero: gradient.optional(), accent: gradient.optional() }).default({}),
      fonts: z.object({
        /** Google Fonts family names. */
        heading: z.string().regex(FONT_FAMILY),
        body: z.string().regex(FONT_FAMILY),
      }),
      fontSizes: z.object({
        base: z.number().int().min(12).max(22),
        heading: z.number().int().min(18).max(56),
      }),
      radius: z.object({
        card: z.number().int().min(0).max(48),
        button: z.number().int().min(0).max(999),
      }),
      shadow: z.enum(['none', 'soft', 'medium', 'strong', 'glow']),
      spacing: z.enum(['compact', 'comfortable', 'airy']),
      buttonStyle: z.enum(BUTTON_STYLES),
    }),
    /** 3. Section order and visibility, and the layout type. */
    layout: z.object({
      type: z.enum(CARD_LAYOUTS),
      sections: z
        .array(z.object({ id: z.enum(CARD_SECTIONS), visible: z.boolean() }))
        .min(1)
        .refine((list) => new Set(list.map((s) => s.id)).size === list.length, {
          message: 'each section may appear once',
        }),
    }),
    /** 4. Header. */
    header: z.object({
      cover: z.discriminatedUnion('type', [
        z.object({ type: z.literal('none') }),
        z.object({ type: z.literal('gradient'), value: gradient }),
        z.object({ type: z.literal('image'), src: assetUrl }),
        z.object({ type: z.literal('video'), src: assetUrl, poster: assetUrl.optional() }),
      ]),
      logoPosition: z.enum(['top-left', 'top-right', 'center', 'beside-name', 'hidden']),
      avatarShape: z.enum(AVATAR_SHAPES),
      bannerHeight: z.enum(['none', 'small', 'medium', 'large']),
      overlay: z.object({ color, opacity: z.number().min(0).max(0.9) }),
      align: z.enum(['left', 'center']),
    }),
    /** 5. Page background. */
    background: z.object({
      type: z.enum(BACKGROUND_TYPES),
      color: color.optional(),
      gradient: gradient.optional(),
      src: assetUrl.optional(),
      pattern: z.enum(BACKGROUND_PATTERNS).optional(),
      /** Colours for animated gradients, patterns and particles. */
      colors: z.array(color).min(2).max(5).optional(),
      speed: z.enum(['slow', 'medium', 'fast']).default('medium'),
    }),
    /** 6. Effects; 0 turns an effect off. */
    effects: z.object({
      tilt: intensity,
      parallax: intensity,
      glass: intensity,
      flip: z.boolean(),
      rotate: intensity,
      floatingDepth: intensity,
      hover: z.enum(['none', 'lift', 'glow', 'scale']),
      scroll: z.enum(['none', 'fade', 'slide', 'zoom']),
    }),
    /** 7. Component variants. */
    components: z.object({
      serviceCard: z.enum(['plain', 'icon', 'card', 'numbered']),
      gallery: z.enum(['grid', 'carousel', 'masonry']),
      testimonials: z.enum(['slider', 'list']),
      icons: z.enum(['line', 'filled', 'duotone']),
    }),
    /** 8. Three.js scene for 3D themes; drawn only when the device can handle it. */
    three: z
      .object({
        model: z.enum(['card', 'logo']),
        material: z.enum(THREE_MATERIALS),
        color: color.optional(),
        lighting: z.enum(['studio', 'soft', 'dramatic']),
        rotationSpeed: z.number().min(0).max(2),
        logoExtrusion: z.number().min(0).max(1),
        interaction: z.enum(['none', 'pointer', 'drag', 'tap-flip']),
      })
      .nullable(),
    /** 9. Custom CSS (Pro plan). Sanitised and scoped to the card before use. */
    custom: z.object({ css: z.string().max(20_000) }).nullable(),
  })
  .superRefine((theme, ctx) => {
    const bg = theme.background;
    const need = (ok: boolean, path: string, message: string) => {
      if (!ok) ctx.addIssue({ code: 'custom', path: ['background', path], message });
    };
    if (bg.type === 'solid') need(Boolean(bg.color), 'color', 'a solid background needs a colour');
    if (bg.type === 'gradient') need(Boolean(bg.gradient), 'gradient', 'needs a gradient');
    if (bg.type === 'image' || bg.type === 'video') need(Boolean(bg.src), 'src', 'needs a source');
    if (bg.type === 'pattern') need(Boolean(bg.pattern), 'pattern', 'needs a pattern');
    if (bg.type === 'animated-gradient' || bg.type === 'particles') {
      need(Boolean(bg.colors), 'colors', 'needs at least two colours');
    }
    if (!theme.layout.sections.some((s) => s.id === 'header' && s.visible)) {
      ctx.addIssue({
        code: 'custom',
        path: ['layout', 'sections'],
        message: 'the header must be visible',
      });
    }
    if (theme.meta.category === '3d') {
      const e = theme.effects;
      const has3d =
        theme.three !== null ||
        e.flip ||
        e.tilt > 0 ||
        e.floatingDepth > 0 ||
        theme.layout.type === 'cube';
      if (!has3d) {
        ctx.addIssue({
          code: 'custom',
          path: ['meta', 'category'],
          message: 'a 3D theme needs a Three.js scene or a 3D effect',
        });
      }
    }
  });

export type CardTheme = z.infer<typeof cardThemeSchema>;
export type CardThemeInput = z.input<typeof cardThemeSchema>;

/** Readable problems for an invalid theme, for example "tokens.colors.primary: …". */
export function validateCardTheme(
  input: unknown,
): { ok: true; theme: CardTheme } | { ok: false; errors: string[] } {
  const parsed = cardThemeSchema.safeParse(input);
  if (parsed.success) return { ok: true, theme: parsed.data };
  return {
    ok: false,
    errors: parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || 'theme'}: ${issue.message}`,
    ),
  };
}

/** Google Fonts stylesheet URL for the theme's two families. */
export function googleFontsUrl(theme: Pick<CardTheme, 'tokens'>): string {
  const families = [...new Set([theme.tokens.fonts.heading, theme.tokens.fonts.body])];
  const query = families
    .map((family) => `family=${family.trim().replace(/ /g, '+')}:wght@400;500;600;700`)
    .join('&');
  return `https://fonts.googleapis.com/css2?${query}&display=swap`;
}

/** Anything in custom CSS that could run code, load other resources or escape the card. */
const FORBIDDEN_CSS = [
  // Whole statements, not only the keyword, so no stray url() is left behind.
  /@import[^;{}]*;?/gi,
  /@charset[^;{}]*;?/gi,
  /@namespace[^;{}]*;?/gi,
  /expression\s*\(/gi,
  /javascript\s*:/gi,
  /vbscript\s*:/gi,
  /behavior\s*:/gi,
  /-moz-binding/gi,
  /<\/?\s*style/gi,
  /<\/?\s*script/gi,
  /url\s*\(\s*(?!["']?(?:https:\/\/|\/v1\/files\/))[^)]*\)/gi,
  /position\s*:\s*fixed/gi,
];

/**
 * Removes dangerous constructs from custom CSS: imports, scripts, expressions, bindings, any
 * url() that is not https or an uploaded file, and fixed positioning (which could cover the
 * page outside the card). Comments are removed too.
 */
export function sanitizeCardCss(css: string): string {
  let result = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const pattern of FORBIDDEN_CSS) result = result.replace(pattern, '');
  return result.replace(/\\/g, '');
}

/**
 * Scopes every selector of (sanitised) CSS to `scope`, so a card's custom CSS can only style
 * that card. @media and @supports blocks are scoped recursively; @keyframes are kept as they
 * are; other at-rules are dropped.
 */
export function scopeCardCss(css: string, scope: string): string {
  const out: string[] = [];
  let i = 0;
  const source = sanitizeCardCss(css);
  while (i < source.length) {
    const open = source.indexOf('{', i);
    if (open === -1) break;
    const prelude = source.slice(i, open).trim();
    // Find the matching closing brace.
    let depth = 1;
    let j = open + 1;
    while (j < source.length && depth > 0) {
      if (source[j] === '{') depth += 1;
      else if (source[j] === '}') depth -= 1;
      j += 1;
    }
    const body = source.slice(open + 1, j - 1);
    if (prelude.startsWith('@media') || prelude.startsWith('@supports')) {
      out.push(`${prelude}{${scopeCardCss(body, scope)}}`);
    } else if (/^@(-webkit-)?keyframes\s/.test(prelude)) {
      out.push(`${prelude}{${body}}`);
    } else if (!prelude.startsWith('@') && prelude) {
      const selectors = prelude
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => (/^(:root|html|body)$/.test(s) ? scope : `${scope} ${s}`));
      out.push(`${selectors.join(', ')}{${body.replace(/[{}]/g, '')}}`);
    }
    i = j;
  }
  return out.join('\n');
}
