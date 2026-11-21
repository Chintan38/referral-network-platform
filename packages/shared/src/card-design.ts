/**
 * Card design: the member theme editor (what a free plan may change, palettes, fonts), the
 * admin theme builder, physical card orders with NFC, and card reports.
 */

import { z } from 'zod';
import type { CardTheme, CardThemeCategory } from './card-theme.js';
import type { CardEventType, CardSource, CardThemeSummary } from './cards.js';
import type { PersonSummary } from './people.js';

export const VIDEO_MAX_BYTES = 20 * 1024 * 1024;

/* ------------------------------------------------------------------------------------------ */
/* Plans                                                                                       */
/* ------------------------------------------------------------------------------------------ */

/** What the member's plan allows in the card editor. */
export interface CardPlanView {
  pro: boolean;
  /** How many My Themes the member may keep. */
  maxMyThemes: number;
}

export const FREE_MY_THEMES = 1;
export const PRO_MY_THEMES = 20;

/**
 * Parts of a theme a free plan may change. Everything else (layout type, sizes, shadows,
 * header, background, effects, component variants, 3D and custom CSS) needs Pro.
 */
export const FREE_THEME_EDITS = [
  'tokens.colors',
  'tokens.fonts',
  'tokens.buttonStyle',
  'tokens.radius',
  'header.avatarShape',
  'layout.sections',
] as const;

/** The Pro feature behind each part of a theme, in the words the editor shows. */
const PRO_PARTS: Array<{ label: string; pick: (t: CardTheme) => unknown }> = [
  { label: 'Layout type', pick: (t) => t.layout.type },
  { label: 'Text sizes', pick: (t) => t.tokens.fontSizes },
  { label: 'Shadows and spacing', pick: (t) => [t.tokens.shadow, t.tokens.spacing] },
  { label: 'Gradients', pick: (t) => t.tokens.gradients },
  {
    label: 'Header cover, logo and banner',
    pick: (t) => ({ ...t.header, avatarShape: undefined }),
  },
  { label: 'Background', pick: (t) => t.background },
  { label: 'Effects and animation', pick: (t) => t.effects },
  { label: 'Component styles', pick: (t) => t.components },
  { label: '3D settings', pick: (t) => t.three },
  { label: 'Custom CSS', pick: (t) => (t.custom?.css?.trim() ? t.custom.css : null) },
];

function stable(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)),
        )
      : v,
  );
}

/** Pro features an edited theme uses compared with the theme it started from. */
export function proChanges(base: CardTheme, edited: CardTheme): string[] {
  return PRO_PARTS.filter((part) => stable(part.pick(base)) !== stable(part.pick(edited))).map(
    (part) => part.label,
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Editor helpers                                                                              */
/* ------------------------------------------------------------------------------------------ */

/** Ready colour palettes for the editor. */
export const THEME_PALETTES: Array<{ name: string; colors: CardTheme['tokens']['colors'] }> = [
  {
    name: 'Ocean',
    colors: {
      primary: '#0b5fff',
      secondary: '#0a2f7a',
      accent: '#00c2a8',
      background: '#f4f7fb',
      surface: '#ffffff',
      text: '#0f172a',
      muted: '#64748b',
    },
  },
  {
    name: 'Saffron',
    colors: {
      primary: '#e8590c',
      secondary: '#9c3d0a',
      accent: '#f9c74f',
      background: '#fff8f0',
      surface: '#ffffff',
      text: '#2b1a0e',
      muted: '#7c6650',
    },
  },
  {
    name: 'Forest',
    colors: {
      primary: '#2f7d4f',
      secondary: '#1b4d31',
      accent: '#c9a227',
      background: '#f3f7f2',
      surface: '#ffffff',
      text: '#14261b',
      muted: '#5f7366',
    },
  },
  {
    name: 'Royal',
    colors: {
      primary: '#5b3cc4',
      secondary: '#2e1a7a',
      accent: '#f0b429',
      background: '#f6f4fc',
      surface: '#ffffff',
      text: '#1d1533',
      muted: '#6c6485',
    },
  },
  {
    name: 'Rose',
    colors: {
      primary: '#d6336c',
      secondary: '#7a1f43',
      accent: '#ffa94d',
      background: '#fff5f8',
      surface: '#ffffff',
      text: '#2b1320',
      muted: '#86677a',
    },
  },
  {
    name: 'Graphite',
    colors: {
      primary: '#f5f5f5',
      secondary: '#9ca3af',
      accent: '#22d3ee',
      background: '#0b0f14',
      surface: '#151b23',
      text: '#f3f4f6',
      muted: '#9ca3af',
    },
  },
  {
    name: 'Gold on black',
    colors: {
      primary: '#d4af37',
      secondary: '#8a6d1d',
      accent: '#f5e6a8',
      background: '#0d0d0d',
      surface: '#1a1a1a',
      text: '#f5f0e1',
      muted: '#a39b85',
    },
  },
  {
    name: 'Mint',
    colors: {
      primary: '#0ca678',
      secondary: '#087f5b',
      accent: '#4dabf7',
      background: '#f1fbf7',
      surface: '#ffffff',
      text: '#0b2a20',
      muted: '#5c7a6f',
    },
  },
];

/** Google Fonts offered in the editor (any family matching the schema is also accepted). */
export const THEME_FONTS = [
  'Inter',
  'Poppins',
  'Montserrat',
  'Lato',
  'Roboto',
  'Open Sans',
  'Nunito',
  'Raleway',
  'Work Sans',
  'DM Sans',
  'Manrope',
  'Playfair Display',
  'Merriweather',
  'Lora',
  'Cormorant Garamond',
  'Libre Baskerville',
  'Space Grotesk',
  'JetBrains Mono',
  'Hind Vadodara',
  'Mukta',
  'Baloo 2',
  'Yatra One',
] as const;

/* ------------------------------------------------------------------------------------------ */
/* Member editor API                                                                           */
/* ------------------------------------------------------------------------------------------ */

/** GET /v1/cards/me/design */
export interface CardDesignView {
  base: CardThemeSummary;
  /** The theme visitors see now. */
  applied: CardTheme;
  /** The base theme as published, for "reset to theme default". */
  baseTheme: CardTheme;
  /** Autosaved editor work not published yet. */
  draft: CardTheme | null;
  draftSavedAt: string | null;
  /** Pro features the draft uses (empty when the member may publish it). */
  draftProChanges: string[];
  /** The My Theme the applied design came from, if any. */
  myThemeId: string | null;
  plan: CardPlanView;
}

/** Item of GET /v1/cards/me/themes */
export interface MyThemeView {
  id: string;
  name: string;
  baseKey: string;
  baseName: string;
  theme: CardTheme;
  updatedAt: string;
}

/* ------------------------------------------------------------------------------------------ */
/* Admin theme builder                                                                         */
/* ------------------------------------------------------------------------------------------ */

export const CARD_TEMPLATE_STATUSES = ['DRAFT', 'PUBLISHED'] as const;
export type CardTemplateStatus = (typeof CARD_TEMPLATE_STATUSES)[number];

export interface ThemeUsage {
  /** Cards using the theme. */
  cards: number;
  published: number;
  /** Of those, cards that customised it. */
  customised: number;
  myThemes: number;
}

/** Item of GET /v1/admin/card-themes */
export interface AdminCardThemeView {
  key: string;
  name: string;
  category: CardThemeCategory;
  tier: 'free' | 'premium';
  version: string;
  status: CardTemplateStatus;
  featured: boolean;
  sortOrder: number;
  previewUrl: string;
  /** False for launch themes nobody has edited (the seed may still update them). */
  edited: boolean;
  usage: ThemeUsage;
  updatedAt: string;
}

/** GET /v1/admin/card-themes/:key */
export interface AdminCardThemeDetail extends AdminCardThemeView {
  theme: CardTheme;
  demo: unknown;
  /** URLs of the demo pictures. */
  files: Record<string, string>;
  versions: Array<{ id: string; version: string; createdAt: string; createdBy: string | null }>;
}

/** The file format of theme import and export. */
export interface CardThemeFile {
  schemaVersion: number;
  theme: CardTheme;
  demo?: unknown;
}

/* ------------------------------------------------------------------------------------------ */
/* Physical cards and NFC                                                                      */
/* ------------------------------------------------------------------------------------------ */

export const CARD_ORDER_KINDS = ['NFC', 'METAL', 'EMBOSSED'] as const;
export type CardOrderKind = (typeof CARD_ORDER_KINDS)[number];

export const CARD_ORDER_KIND_LABELS: Record<CardOrderKind, string> = {
  NFC: 'NFC card (PVC)',
  METAL: 'Metal NFC card',
  EMBOSSED: '3D embossed NFC card',
};

export const CARD_ORDER_STATUSES = [
  'DRAFT',
  'AWAITING_PAYMENT',
  'PAID',
  'IN_PRODUCTION',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
] as const;
export type CardOrderStatus = (typeof CARD_ORDER_STATUSES)[number];

export const CARD_ORDER_STATUS_LABELS: Record<CardOrderStatus, string> = {
  DRAFT: 'Draft',
  AWAITING_PAYMENT: 'Awaiting payment',
  PAID: 'Paid',
  IN_PRODUCTION: 'Design and printing',
  SHIPPED: 'Shipped',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

/** Status changes an admin may make. */
export const CARD_ORDER_TRANSITIONS: Record<CardOrderStatus, CardOrderStatus[]> = {
  DRAFT: ['AWAITING_PAYMENT', 'CANCELLED'],
  AWAITING_PAYMENT: ['PAID', 'CANCELLED'],
  PAID: ['IN_PRODUCTION', 'CANCELLED'],
  IN_PRODUCTION: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
};

export const CARD_ORDER_MAX_QUANTITY = 500;

const pincode = z
  .string()
  .trim()
  .regex(/^[1-9][0-9]{5}$/, 'a 6-digit PIN code');
const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9][0-9 ()-]{6,19}$/, 'a phone number');

export const cardOrderInputSchema = z
  .object({
    kind: z.enum(CARD_ORDER_KINDS),
    quantity: z.number().int().min(1).max(CARD_ORDER_MAX_QUANTITY),
    design: z.object({
      /** Printed from the member's card theme, or from the uploaded artwork. */
      source: z.enum(['card-theme', 'upload']),
      nameOnCard: z.string().trim().min(2).max(60),
      titleOnCard: z.string().trim().max(80).optional(),
      logoFileId: z.uuid().optional(),
      frontFileId: z.uuid().optional(),
      backFileId: z.uuid().optional(),
      notes: z.string().trim().max(1000).optional(),
    }),
    shipping: z.object({
      name: z.string().trim().min(2).max(80),
      phone,
      line1: z.string().trim().min(3).max(200),
      line2: z.string().trim().max(200).optional(),
      city: z.string().trim().min(2).max(80),
      state: z.string().trim().min(2).max(80),
      pincode,
    }),
    /** Bulk orders for a company or chapter. */
    organization: z
      .object({ type: z.enum(['company', 'chapter']), name: z.string().trim().min(2).max(120) })
      .optional(),
  })
  .superRefine((order, ctx) => {
    if (order.design.source === 'upload' && !order.design.frontFileId) {
      ctx.addIssue({
        code: 'custom',
        path: ['design', 'frontFileId'],
        message: 'upload the front design',
      });
    }
    if (order.quantity > 1 && !order.organization) {
      ctx.addIssue({
        code: 'custom',
        path: ['organization'],
        message: 'name the company or chapter for an order of more than one card',
      });
    }
  });
export type CardOrderInput = z.infer<typeof cardOrderInputSchema>;

/** GET /v1/cards/order-options */
export interface CardOrderOptions {
  kinds: Array<{ kind: CardOrderKind; label: string; pricePaise: number; description: string }>;
  /** Discount for bulk orders, in percent, from this quantity. */
  bulk: { fromQuantity: number; discountPercent: number };
  /** Payment is completed with the team until online payments are switched on. */
  paymentNote: string;
}

export function orderAmountPaise(
  unitPaise: number,
  quantity: number,
  bulk: CardOrderOptions['bulk'],
): number {
  const gross = unitPaise * quantity;
  const discount =
    quantity >= bulk.fromQuantity ? Math.round((gross * bulk.discountPercent) / 100) : 0;
  return gross - discount;
}

export const NFC_CARD_STATUSES = ['UNASSIGNED', 'ACTIVE', 'DISABLED'] as const;
export type NfcCardStatus = (typeof NFC_CARD_STATUSES)[number];

export interface NfcCardView {
  id: string;
  shortCode: string;
  /** The URL written on the chip. */
  url: string;
  status: NfcCardStatus;
  /** Card the chip opens; null when not assigned. */
  username: string | null;
  holderName: string | null;
  orderId: string | null;
  taps: number;
  lastTapAt: string | null;
  /** Whether the viewer may point the chip at another card. */
  canAssign: boolean;
}

export interface CardOrderView {
  id: string;
  reference: string;
  kind: CardOrderKind;
  quantity: number;
  status: CardOrderStatus;
  amountPaise: number | null;
  design: CardOrderInput['design'];
  shipping: CardOrderInput['shipping'] | null;
  organization: CardOrderInput['organization'] | null;
  tracking: string | null;
  /** URLs of uploaded artwork. */
  files: Record<string, string>;
  cardUsername: string | null;
  nfcCards: NfcCardView[];
  history: Array<{ status: CardOrderStatus; at: string; note: string | null }>;
  createdAt: string;
  updatedAt: string;
}

/** Admin list item adds who ordered. */
export interface AdminCardOrderView extends CardOrderView {
  member: PersonSummary;
  adminNote: string | null;
}

/** Order number shown to members and admins. */
export function cardOrderReference(id: string, createdAt: Date | string): string {
  const year = new Date(createdAt).getUTCFullYear();
  return `CARD-${year}-${id.replace(/-/g, '').slice(0, 6).toUpperCase()}`;
}

/* ------------------------------------------------------------------------------------------ */
/* Reports                                                                                     */
/* ------------------------------------------------------------------------------------------ */

/** GET /v1/cards/me/stats/daily */
export interface CardDailyStats {
  days: Array<{ date: string; views: number; taps: number; saves: number; leads: number }>;
  sources: Partial<Record<CardSource, number>>;
  devices: Record<string, number>;
  taps: Partial<Record<CardEventType, number>>;
}

/** GET /v1/admin/cards/report */
export interface AdminCardReport {
  totals: {
    cards: number;
    published: number;
    views30Days: number;
    taps30Days: number;
    saves30Days: number;
    leads30Days: number;
    nfcActive: number;
    openOrders: number;
  };
  ordersByStatus: Partial<Record<CardOrderStatus, number>>;
  themes: Array<{ key: string; name: string; tier: 'free' | 'premium'; usage: ThemeUsage }>;
  topCards: Array<{
    username: string;
    displayName: string | null;
    themeKey: string;
    views: number;
    taps: number;
    saves: number;
    leads: number;
  }>;
}
