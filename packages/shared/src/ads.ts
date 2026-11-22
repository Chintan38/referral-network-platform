/** Ads (behind the ads module, off by default): advertisers, placements, ads, serving, reports. */

import { z } from 'zod';

export const AD_STATUSES = ['DRAFT', 'ACTIVE', 'PAUSED', 'ENDED'] as const;
export type AdStatus = (typeof AD_STATUSES)[number];

export const AD_PRICING = ['FLAT', 'CPM', 'CPC'] as const;
export type AdPricing = (typeof AD_PRICING)[number];

export const AD_PRICING_LABELS: Record<AdPricing, string> = {
  FLAT: 'Flat fee for the campaign',
  CPM: 'Per 1,000 impressions',
  CPC: 'Per click',
};

export const AD_AUDIENCES = ['everyone', 'members', 'guests'] as const;
export type AdAudience = (typeof AD_AUDIENCES)[number];

export const adTargetingSchema = z.object({
  audience: z.enum(AD_AUDIENCES).default('everyone'),
  /** Members in these cities (empty: any). Only signed-in members match city, category or group. */
  cityIds: z.array(z.uuid()).max(50).default([]),
  categoryIds: z.array(z.uuid()).max(50).default([]),
  /** Verified members of these business groups. */
  groupIds: z.array(z.uuid()).max(20).default([]),
});
export type AdTargeting = z.infer<typeof adTargetingSchema>;

export const advertiserInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  contactName: z.string().trim().max(80).optional(),
  contactEmail: z.email().max(254).optional(),
  contactPhone: z.string().trim().max(20).optional(),
  gstin: z.string().trim().toUpperCase().max(15).optional(),
  notes: z.string().trim().max(1000).optional(),
  isActive: z.boolean().default(true),
});
export type AdvertiserInput = z.infer<typeof advertiserInputSchema>;

export const adInputSchema = z
  .object({
    advertiserId: z.uuid(),
    title: z.string().trim().min(2).max(60),
    body: z.string().trim().max(200).default(''),
    imageFileId: z.uuid().nullable().default(null),
    targetUrl: z
      .string()
      .trim()
      .max(500)
      .regex(/^https:\/\/[^\s"'<>]+$/, 'an https:// address'),
    ctaLabel: z.string().trim().min(2).max(24).default('Learn more'),
    placements: z.array(z.string().max(40)).min(1).max(10),
    targeting: adTargetingSchema,
    status: z.enum(AD_STATUSES).default('DRAFT'),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime().nullable().default(null),
    weight: z.number().int().min(1).max(10).default(1),
    frequencyCap: z.number().int().min(1).max(100).default(3),
    pricing: z.enum(AD_PRICING).default('FLAT'),
    ratePaise: z.number().int().min(0).max(1_000_000_000).default(0),
  })
  .refine((a) => !a.endsAt || a.endsAt > a.startsAt, {
    message: 'must end after it starts',
    path: ['endsAt'],
  });
export type AdInput = z.infer<typeof adInputSchema>;

export interface AdvertiserView extends AdvertiserInput {
  id: string;
  ads: number;
  createdAt: string;
}

export interface AdPlacementView {
  id: string;
  key: string;
  name: string;
  description: string;
  maxAds: number;
  isActive: boolean;
}

/** Item of GET /v1/admin/ads */
export interface AdView extends AdInput {
  id: string;
  advertiserName: string;
  imageUrl: string | null;
  impressions: number;
  clicks: number;
  createdAt: string;
}

/** An ad as a page shows it (GET /v1/public/ads). */
export interface ServedAd {
  id: string;
  title: string;
  body: string;
  imageUrl: string | null;
  ctaLabel: string;
  advertiser: string;
  /** Counts the click and opens the advertiser's page. */
  clickUrl: string;
}

/** GET /v1/admin/ads/report */
export interface AdsReport {
  range: { from: string; to: string };
  totals: { impressions: number; clicks: number; ctr: number | null; revenuePaise: number };
  byAd: Array<{
    id: string;
    title: string;
    advertiser: string;
    status: AdStatus;
    pricing: AdPricing;
    impressions: number;
    clicks: number;
    ctr: number | null;
    revenuePaise: number;
  }>;
  byPlacement: Array<{ placement: string; name: string; impressions: number; clicks: number }>;
  daily: Array<{ date: string; impressions: number; clicks: number }>;
}

/** Revenue an ad earns: the flat fee, impressions × CPM ÷ 1,000 or clicks × CPC. */
export function adRevenuePaise(
  ad: { pricing: AdPricing; ratePaise: number },
  impressions: number,
  clicks: number,
): number {
  if (ad.pricing === 'CPM') return Math.round((impressions * ad.ratePaise) / 1000);
  if (ad.pricing === 'CPC') return clicks * ad.ratePaise;
  return ad.ratePaise;
}
