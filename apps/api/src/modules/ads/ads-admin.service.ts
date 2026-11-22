import { HttpStatus, Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import {
  adInputSchema,
  adRevenuePaise,
  advertiserInputSchema,
  type AdInput,
  type AdPlacementView,
  type AdsReport,
  type AdView,
  type AdvertiserView,
} from '@rnp/shared';
import {
  ApiError,
  AuditService,
  FilesService,
  PRISMA,
  type Db,
  type UploadedImageFile,
} from '../../core/index.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const DEFAULT_PLACEMENTS = [
  {
    key: 'dashboard',
    name: 'Member dashboard',
    description: "Below the numbers on each member's dashboard",
    maxAds: 1,
  },
  {
    key: 'asks-search',
    name: 'Public Ask search',
    description: 'Between results of the public Ask search',
    maxAds: 1,
  },
  {
    key: 'browse',
    name: 'Browse people',
    description: 'On the Browse page for members and guests',
    maxAds: 1,
  },
];

function invalid(
  code: string,
  error: { issues: Array<{ path: PropertyKey[]; message: string }> },
): ApiError {
  return new ApiError(HttpStatus.BAD_REQUEST, code, 'Some details are not valid', {
    errors: error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
  });
}

type AdRow = Awaited<ReturnType<Db['ad']['findFirstOrThrow']>> & { advertiser: { name: string } };

/** Advertisers, placements and ads, and the ads report. */
@Injectable()
export class AdsAdminService implements OnApplicationBootstrap {
  /** The built-in placements exist even if the table was emptied. */
  async onApplicationBootstrap(): Promise<void> {
    await this.db.adPlacement.createMany({ data: DEFAULT_PLACEMENTS, skipDuplicates: true });
  }

  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly files: FilesService,
  ) {}

  /* Advertisers */

  async advertisers(): Promise<AdvertiserView[]> {
    const rows = await this.db.adAdvertiser.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { ads: true } } },
    });
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      contactName: r.contactName ?? undefined,
      contactEmail: r.contactEmail ?? undefined,
      contactPhone: r.contactPhone ?? undefined,
      gstin: r.gstin ?? undefined,
      notes: r.notes ?? undefined,
      isActive: r.isActive,
      ads: r._count.ads,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async saveAdvertiser(
    adminId: string,
    id: string | null,
    input: unknown,
  ): Promise<AdvertiserView[]> {
    const current = id ? await this.db.adAdvertiser.findFirst({ where: { id } }) : null;
    if (id && !current)
      throw new ApiError(HttpStatus.NOT_FOUND, 'ADVERTISER_NOT_FOUND', 'Advertiser not found');
    const parsed = advertiserInputSchema.safeParse({ ...(current ?? {}), ...(input as object) });
    if (!parsed.success) throw invalid('ADVERTISER_INVALID', parsed.error);
    const data = {
      name: parsed.data.name,
      contactName: parsed.data.contactName ?? null,
      contactEmail: parsed.data.contactEmail ?? null,
      contactPhone: parsed.data.contactPhone ?? null,
      gstin: parsed.data.gstin ?? null,
      notes: parsed.data.notes ?? null,
      isActive: parsed.data.isActive,
    };
    const row = id
      ? await this.db.adAdvertiser.update({ where: { id }, data })
      : await this.db.adAdvertiser.create({ data });
    await this.audit.record({
      actorUserId: adminId,
      action: id ? 'ads.advertiser.update' : 'ads.advertiser.create',
      entityType: 'ad_advertiser',
      entityId: row.id,
    });
    return this.advertisers();
  }

  /* Placements */

  async placements(): Promise<AdPlacementView[]> {
    const rows = await this.db.adPlacement.findMany({ orderBy: { createdAt: 'asc' } });
    return rows.map((r) => ({
      id: r.id,
      key: r.key,
      name: r.name,
      description: r.description,
      maxAds: r.maxAds,
      isActive: r.isActive,
    }));
  }

  async updatePlacement(
    adminId: string,
    id: string,
    input: { name?: string; maxAds?: number; isActive?: boolean },
  ): Promise<AdPlacementView[]> {
    const updated = await this.db.adPlacement.updateMany({ where: { id }, data: input });
    if (!updated.count)
      throw new ApiError(HttpStatus.NOT_FOUND, 'PLACEMENT_NOT_FOUND', 'Placement not found');
    await this.audit.record({
      actorUserId: adminId,
      action: 'ads.placement.update',
      entityType: 'ad_placement',
      entityId: id,
      metadata: input,
    });
    return this.placements();
  }

  /* Ads */

  async ads(): Promise<AdView[]> {
    const rows = (await this.db.ad.findMany({
      orderBy: { createdAt: 'desc' },
      include: { advertiser: { select: { name: true } } },
    })) as AdRow[];
    const totals = await this.db.adDailyStat.groupBy({
      by: ['adId'],
      _sum: { impressions: true, clicks: true },
    });
    return rows.map((r) => {
      const t = totals.find((x) => x.adId === r.id);
      return this.toView(r, t?._sum.impressions ?? 0, t?._sum.clicks ?? 0);
    });
  }

  async saveAd(adminId: string, id: string | null, input: unknown): Promise<AdView[]> {
    const current = id
      ? ((await this.db.ad.findFirst({
          where: { id },
          include: { advertiser: { select: { name: true } } },
        })) as AdRow | null)
      : null;
    if (id && !current) throw new ApiError(HttpStatus.NOT_FOUND, 'AD_NOT_FOUND', 'Ad not found');
    const merged = current ? { ...this.toView(current, 0, 0), ...(input as object) } : input;
    const parsed = adInputSchema.safeParse(merged);
    if (!parsed.success) throw invalid('AD_INVALID', parsed.error);
    const a = parsed.data;
    const placements = await this.db.adPlacement.findMany({
      where: { key: { in: a.placements } },
      select: { key: true },
    });
    if (placements.length !== new Set(a.placements).size) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'AD_INVALID', 'Unknown placement', {
        errors: ['placements: unknown placement'],
      });
    }
    if (!(await this.db.adAdvertiser.findFirst({ where: { id: a.advertiserId } }))) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'AD_INVALID', 'Unknown advertiser', {
        errors: ['advertiserId: unknown advertiser'],
      });
    }
    const data = this.data(a);
    const row = id
      ? await this.db.ad.update({ where: { id }, data })
      : await this.db.ad.create({ data: { ...data, createdById: adminId } });
    await this.audit.record({
      actorUserId: adminId,
      action: id ? 'ads.ad.update' : 'ads.ad.create',
      entityType: 'ad',
      entityId: row.id,
      metadata: { status: a.status },
    });
    return this.ads();
  }

  async upload(file: UploadedImageFile): Promise<{ fileId: string; url: string }> {
    const id = await this.files.saveImage(file);
    return { fileId: id, url: `/v1/files/${id}` };
  }

  /* Report */

  async report(from?: string, to?: string): Promise<AdsReport> {
    const end = to ?? new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
    const start =
      from ?? new Date(Date.parse(`${end}T00:00:00Z`) - 29 * 86_400_000).toISOString().slice(0, 10);
    if (!DATE.test(start) || !DATE.test(end) || start > end) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'RANGE_INVALID',
        'Use dates such as 2026-11-01, from before to',
      );
    }
    const [stats, ads, placements] = await Promise.all([
      this.db.adDailyStat.findMany({
        where: { date: { gte: new Date(`${start}T00:00:00Z`), lte: new Date(`${end}T00:00:00Z`) } },
      }),
      this.db.ad.findMany({ include: { advertiser: { select: { name: true } } } }),
      this.db.adPlacement.findMany(),
    ]);
    const startAt = new Date(Date.parse(`${start}T00:00:00Z`) - 330 * 60_000);
    const endAt = new Date(Date.parse(`${end}T00:00:00Z`) - 330 * 60_000 + 86_400_000);
    const ctr = (i: number, c: number) => (i > 0 ? c / i : null);
    const byAd = ads
      .map((ad) => {
        const s = stats.filter((x) => x.adId === ad.id);
        const impressions = s.reduce((a, x) => a + x.impressions, 0);
        const clicks = s.reduce((a, x) => a + x.clicks, 0);
        // A flat fee counts in the period its campaign starts.
        const revenuePaise =
          ad.pricing === 'FLAT'
            ? ad.startsAt >= startAt && ad.startsAt < endAt
              ? ad.ratePaise
              : 0
            : adRevenuePaise(ad, impressions, clicks);
        return {
          id: ad.id,
          title: ad.title,
          advertiser: ad.advertiser.name,
          status: ad.status,
          pricing: ad.pricing,
          impressions,
          clicks,
          ctr: ctr(impressions, clicks),
          revenuePaise,
        };
      })
      .filter((r) => r.impressions > 0 || r.revenuePaise > 0 || r.status === 'ACTIVE')
      .sort((a, b) => b.impressions - a.impressions);
    const days: AdsReport['daily'] = [];
    for (
      let d = start;
      d <= end;
      d = new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
    ) {
      const s = stats.filter((x) => x.date.toISOString().slice(0, 10) === d);
      days.push({
        date: d,
        impressions: s.reduce((a, x) => a + x.impressions, 0),
        clicks: s.reduce((a, x) => a + x.clicks, 0),
      });
    }
    const impressions = stats.reduce((a, x) => a + x.impressions, 0);
    const clicks = stats.reduce((a, x) => a + x.clicks, 0);
    return {
      range: { from: start, to: end },
      totals: {
        impressions,
        clicks,
        ctr: ctr(impressions, clicks),
        revenuePaise: byAd.reduce((a, r) => a + r.revenuePaise, 0),
      },
      byAd,
      byPlacement: placements.map((p) => {
        const s = stats.filter((x) => x.placement === p.key);
        return {
          placement: p.key,
          name: p.name,
          impressions: s.reduce((a, x) => a + x.impressions, 0),
          clicks: s.reduce((a, x) => a + x.clicks, 0),
        };
      }),
      daily: days,
    };
  }

  private data(a: AdInput) {
    return {
      advertiserId: a.advertiserId,
      title: a.title,
      body: a.body,
      imageFileId: a.imageFileId,
      targetUrl: a.targetUrl,
      ctaLabel: a.ctaLabel,
      placements: a.placements,
      targeting: a.targeting,
      status: a.status,
      startsAt: new Date(a.startsAt),
      endsAt: a.endsAt ? new Date(a.endsAt) : null,
      weight: a.weight,
      frequencyCap: a.frequencyCap,
      pricing: a.pricing,
      ratePaise: a.ratePaise,
    };
  }

  private toView(r: AdRow, impressions: number, clicks: number): AdView {
    return {
      id: r.id,
      advertiserId: r.advertiserId,
      advertiserName: r.advertiser.name,
      title: r.title,
      body: r.body,
      imageFileId: r.imageFileId,
      imageUrl: r.imageFileId ? `/v1/files/${r.imageFileId}` : null,
      targetUrl: r.targetUrl,
      ctaLabel: r.ctaLabel,
      placements: r.placements as string[],
      targeting: r.targeting as AdView['targeting'],
      status: r.status,
      startsAt: r.startsAt.toISOString(),
      endsAt: r.endsAt?.toISOString() ?? null,
      weight: r.weight,
      frequencyCap: r.frequencyCap,
      pricing: r.pricing,
      ratePaise: r.ratePaise,
      impressions,
      clicks,
      createdAt: r.createdAt.toISOString(),
    };
  }
}
