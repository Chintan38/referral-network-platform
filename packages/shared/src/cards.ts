/** Digital visiting cards: content, public views, leads, appointments and helpers. */

import { z } from 'zod';
import type { CardTheme, CardThemeCategory } from './card-theme.js';
import type { GroupBadge } from './people.js';
import type { Level, RatingSummary } from './points.js';

/** Card addresses: /u/<username>. */
export const CARD_USERNAME = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/;

const RESERVED_USERNAMES = new Set([
  'admin',
  'api',
  'app',
  'card',
  'cards',
  'help',
  'login',
  'me',
  'new',
  'settings',
  'superadmin',
  'support',
  'themes',
  'www',
]);

/** Why a username cannot be used, or null when it is fine. */
export function cardUsernameProblem(username: string): string | null {
  if (!CARD_USERNAME.test(username)) {
    return 'Use 3 to 30 lowercase letters, digits or hyphens, starting and ending with a letter or digit';
  }
  if (username.includes('--')) return 'Do not use two hyphens in a row';
  if (RESERVED_USERNAMES.has(username)) return 'This address is reserved';
  return null;
}

const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) => text(max).optional();
const fileId = z.uuid();
const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .regex(/^https:\/\/[^\s"'<>]+$/, 'an https:// address');
const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9][0-9 ()-]{6,19}$/, 'a phone number');
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'a time such as 09:30');

export const cardContentSchema = z.object({
  displayName: optionalText(80),
  designation: optionalText(80),
  companyName: optionalText(100),
  tagline: optionalText(140),
  about: optionalText(2000),
  photoFileId: fileId.optional(),
  logoFileId: fileId.optional(),
  coverFileId: fileId.optional(),
  contact: z
    .object({
      phone: phone.optional(),
      whatsapp: phone.optional(),
      email: z.email().max(254).optional(),
      address: optionalText(300),
      mapsUrl: httpsUrl.optional(),
      website: httpsUrl.optional(),
    })
    .default({}),
  services: z
    .array(
      z.object({ title: text(80).min(1), description: optionalText(300), price: optionalText(40) }),
    )
    .max(30)
    .default([]),
  products: z
    .array(
      z.object({
        title: text(80).min(1),
        description: optionalText(300),
        price: optionalText(40),
        imageFileId: fileId.optional(),
        link: httpsUrl.optional(),
      }),
    )
    .max(50)
    .default([]),
  gallery: z
    .array(z.object({ fileId, caption: optionalText(120) }))
    .max(30)
    .default([]),
  /** Uploaded PDF. */
  catalogFileId: fileId.optional(),
  /** YouTube, Vimeo or an https .mp4 file. */
  videoUrl: httpsUrl.optional(),
  social: z
    .array(z.object({ label: text(40).min(1), url: httpsUrl }))
    .max(12)
    .default([]),
  payment: z
    .object({
      upiId: z
        .string()
        .trim()
        .regex(/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/, 'a UPI ID such as name@bank')
        .optional(),
      payeeName: optionalText(80),
      bank: z
        .object({
          accountName: text(80).min(1),
          accountNumber: z.string().regex(/^[0-9]{6,20}$/),
          ifsc: z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'an IFSC code'),
          bankName: text(80).min(1),
        })
        .optional(),
    })
    .default({}),
  leadForm: z.object({ enabled: z.boolean() }).default({ enabled: true }),
  appointment: z
    .object({
      enabled: z.boolean(),
      /** 0 = Sunday … 6 = Saturday. */
      days: z.array(z.number().int().min(0).max(6)).max(7),
      start: time,
      end: time,
      slotMinutes: z.number().int().min(15).max(240),
    })
    .default({
      enabled: false,
      days: [1, 2, 3, 4, 5],
      start: '10:00',
      end: '18:00',
      slotMinutes: 30,
    }),
  show: z
    .object({ badges: z.boolean(), level: z.boolean(), testimonials: z.boolean() })
    .default({ badges: true, level: true, testimonials: true }),
  /**
   * Visit counting: `analytics` off stops all counting on the card; `visitorOptOut` shows
   * visitors a "Do not count my visits" switch.
   */
  privacy: z
    .object({ analytics: z.boolean(), visitorOptOut: z.boolean() })
    .default({ analytics: true, visitorOptOut: false }),
});

export type CardContent = z.infer<typeof cardContentSchema>;
export type CardContentInput = z.input<typeof cardContentSchema>;

export const CARD_STATUSES = ['DRAFT', 'PUBLISHED'] as const;
export type CardStatus = (typeof CARD_STATUSES)[number];

/** Taps and views the card page reports. */
export const CARD_EVENTS = [
  'VIEW',
  'CALL',
  'WHATSAPP',
  'EMAIL',
  'SMS',
  'DIRECTIONS',
  'SAVE_CONTACT',
  'SOCIAL',
  'SHARE',
  'WEBSITE',
] as const;
export type CardEventType = (typeof CARD_EVENTS)[number];

export const CARD_SOURCES = ['link', 'qr', 'nfc', 'whatsapp', 'search', 'other'] as const;
export type CardSource = (typeof CARD_SOURCES)[number];

/** Item of GET /v1/public/card-themes */
export interface CardThemeSummary {
  key: string;
  name: string;
  category: CardThemeCategory;
  tags: string[];
  tier: 'free' | 'premium';
  version: string;
  featured: boolean;
  previewUrl: string;
  description: string | null;
}

/** GET /v1/public/card-themes/:key */
export interface CardThemeDetail extends CardThemeSummary {
  theme: CardTheme;
  /** Sample content to show the theme with. */
  demo: CardContent;
}

/** What the card page needs, assembled by the API. File ids are already turned into URLs. */
export interface PublicCardView {
  username: string;
  url: string;
  content: CardContent;
  files: Record<string, string>;
  theme: CardTheme;
  owner: {
    badges: GroupBadge[];
    level: Level | null;
    points: number | null;
    verified: boolean;
    rating: RatingSummary | null;
    testimonials: Array<{ rating: number; text: string; author: string }>;
  };
  /** Demo previews cannot take leads or bookings. */
  demo: boolean;
}

/** GET /v1/cards/me */
export interface MyCardView {
  id: string;
  username: string;
  status: CardStatus;
  templateKey: string;
  /** True when the member customised the theme in the design editor. */
  customDesign: boolean;
  /** True when the design editor has unpublished changes. */
  hasDesignDraft: boolean;
  content: CardContent;
  files: Record<string, string>;
  publishedAt: string | null;
  updatedAt: string;
}

export const LEAD_STATUSES = ['NEW', 'CONTACTED', 'CLOSED'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export interface CardLeadView {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  message: string | null;
  status: LeadStatus;
  createdAt: string;
}

export const APPOINTMENT_STATUSES = ['REQUESTED', 'CONFIRMED', 'DECLINED', 'CANCELLED'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export interface AppointmentView {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  note: string | null;
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
  createdAt: string;
}

/** GET /v1/cards/me/stats */
export interface CardStats {
  last30Days: Partial<Record<CardEventType, number>>;
  uniqueVisitors30Days: number;
  leads: number;
  appointments: number;
}

/** upi://pay link that UPI apps open (and that the UPI QR code encodes). */
export function upiPayUrl(upiId: string, payeeName?: string): string {
  const params = new URLSearchParams({ pa: upiId, cu: 'INR' });
  if (payeeName) params.set('pn', payeeName);
  return `upi://pay?${params.toString()}`;
}

/** Embeddable URL for YouTube and Vimeo links; mp4 files are played directly. */
export function videoEmbed(url: string): { kind: 'iframe' | 'file'; src: string } | null {
  const youtube =
    /^https:\/\/(?:www\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{6,15})/.exec(
      url,
    );
  if (youtube)
    return { kind: 'iframe', src: `https://www.youtube-nocookie.com/embed/${youtube[1]}` };
  const vimeo = /^https:\/\/(?:www\.)?vimeo\.com\/(\d{5,12})/.exec(url);
  if (vimeo) return { kind: 'iframe', src: `https://player.vimeo.com/video/${vimeo[1]}` };
  if (/^https:\/\/[^\s]+\.mp4(\?[^\s]*)?$/i.test(url)) return { kind: 'file', src: url };
  return null;
}

function vcardEscape(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/[,;]/g, (c) => `\\${c}`);
}

/** vCard 3.0 for "Save contact". */
export function buildVCard(card: {
  content: CardContent;
  url: string;
  photoUrl?: string | null;
}): string {
  const c = card.content;
  const name = c.displayName ?? 'Contact';
  const parts = name.trim().split(/\s+/);
  const last = parts.length > 1 ? parts.pop()! : '';
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `N:${vcardEscape(last)};${vcardEscape(parts.join(' '))};;;`,
    `FN:${vcardEscape(name)}`,
  ];
  if (c.companyName) lines.push(`ORG:${vcardEscape(c.companyName)}`);
  if (c.designation) lines.push(`TITLE:${vcardEscape(c.designation)}`);
  if (c.contact.phone) lines.push(`TEL;TYPE=CELL:${c.contact.phone}`);
  if (c.contact.whatsapp && c.contact.whatsapp !== c.contact.phone) {
    lines.push(`TEL;TYPE=WORK:${c.contact.whatsapp}`);
  }
  if (c.contact.email) lines.push(`EMAIL;TYPE=INTERNET:${c.contact.email}`);
  if (c.contact.address) lines.push(`ADR;TYPE=WORK:;;${vcardEscape(c.contact.address)};;;;`);
  if (c.contact.website) lines.push(`URL:${c.contact.website}`);
  lines.push(`URL;TYPE=CARD:${card.url}`);
  if (card.photoUrl) lines.push(`PHOTO;VALUE=URI:${card.photoUrl}`);
  if (c.tagline) lines.push(`NOTE:${vcardEscape(c.tagline)}`);
  lines.push('END:VCARD');
  return lines.join('\r\n') + '\r\n';
}

/**
 * Free appointment slots on a day (local times as HH:MM), given the card's working hours and
 * the slots already taken.
 */
export function appointmentSlots(
  config: CardContent['appointment'],
  weekday: number,
  taken: string[],
): string[] {
  if (!config.enabled || !config.days.includes(weekday)) return [];
  const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const slots: string[] = [];
  for (
    let m = toMinutes(config.start);
    m + config.slotMinutes <= toMinutes(config.end);
    m += config.slotMinutes
  ) {
    const label = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    if (!taken.includes(label)) slots.push(label);
  }
  return slots;
}
