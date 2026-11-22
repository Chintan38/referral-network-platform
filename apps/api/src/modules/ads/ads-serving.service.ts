import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { adTargetingSchema, type AdTargeting, type ServedAd } from '@rnp/shared';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Redis } from 'ioredis';
import { MASTER_DATA, type MasterDataReader } from '../../contracts/index.js';
import {
  ENV,
  PRISMA,
  QUEUES,
  QueueService,
  RateLimiter,
  REDIS,
  UsersService,
  type Db,
  type Env,
  type RequestMeta,
} from '../../core/index.js';

export const FLUSH_JOB = 'ads.flush-counts';
const FLUSH_EVERY_MS = 60_000;
const BUFFER_KEY = 'ads:buffer';
const CLICKS_PER_VIEWER_PER_DAY = 3;
const BOT = /bot|crawler|spider|crawling|preview|facebookexternalhit|slurp|curl|wget|headless/i;

/** Today in India time, YYYY-MM-DD. */
function istDay(at = new Date()): string {
  return new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

interface Viewer {
  key: string;
  userId: string | null;
  bot: boolean;
}

interface ViewerProfile {
  member: boolean;
  cityId: string | null;
  categoryIds: string[];
  groupIds: string[];
}

/** Whether an ad's targeting matches a viewer. Guests only match untargeted ads. */
export function matchesTargeting(t: AdTargeting, v: ViewerProfile): boolean {
  if (t.audience === 'members' && !v.member) return false;
  if (t.audience === 'guests' && v.member) return false;
  if (t.cityIds.length && (!v.cityId || !t.cityIds.includes(v.cityId))) return false;
  if (t.categoryIds.length && !t.categoryIds.some((c) => v.categoryIds.includes(c))) return false;
  if (t.groupIds.length && !t.groupIds.some((g) => v.groupIds.includes(g))) return false;
  return true;
}

/**
 * Serves ads: active, scheduled now, in the placement, matching the viewer, under the viewer's
 * daily frequency cap; picked by weight. Impressions and clicks are counted in Redis and
 * written to ad_daily_stats every minute. Visitors are never stored, only a daily hash.
 */
@Injectable()
export class AdsServingService implements OnModuleInit {
  private readonly logger = new Logger(AdsServingService.name);

  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Env,
    @Inject(MASTER_DATA) private readonly masterData: MasterDataReader,
    private readonly users: UsersService,
    private readonly rateLimiter: RateLimiter,
    private readonly queues: QueueService,
  ) {}

  onModuleInit(): void {
    this.queues.registerProcessor(QUEUES.maintenance, FLUSH_JOB, () => this.flush());
    this.queues.registerScheduler(QUEUES.maintenance, 'ads-flush', FLUSH_EVERY_MS, FLUSH_JOB);
  }

  viewer(userId: string | null, meta: RequestMeta): Viewer {
    const day = istDay();
    const key = userId
      ? `u:${userId}`
      : `v:${createHmac('sha256', this.env.JWT_ACCESS_SECRET)
          .update(`ads|${day}|${meta.ip ?? ''}|${meta.userAgent ?? ''}`)
          .digest('hex')
          .slice(0, 24)}`;
    return { key, userId, bot: BOT.test(meta.userAgent ?? '') };
  }

  private token(adId: string, placement: string, day: string): string {
    return createHmac('sha256', this.env.JWT_ACCESS_SECRET)
      .update(`ad-click|${adId}|${placement}|${day}`)
      .digest('hex')
      .slice(0, 32);
  }

  private async profile(userId: string | null): Promise<ViewerProfile> {
    if (!userId) return { member: false, cityId: null, categoryIds: [], groupIds: [] };
    const [profiles, categories, badges] = await Promise.all([
      this.users.profiles([userId]),
      this.masterData.categoriesOf([userId]),
      this.masterData.badges([userId]),
    ]);
    return {
      member: true,
      cityId: profiles.get(userId)?.cityId ?? null,
      categoryIds: (categories.get(userId) ?? []).map((c) => c.id),
      groupIds: (badges.get(userId) ?? []).filter((b) => b.verified).map((b) => b.groupId),
    };
  }

  async serve(placementKey: string, viewer: Viewer, now = new Date()): Promise<ServedAd[]> {
    const placement = await this.db.adPlacement.findFirst({
      where: { key: placementKey, isActive: true },
    });
    if (!placement || placement.maxAds < 1) return [];
    const candidates = await this.db.ad.findMany({
      where: {
        status: 'ACTIVE',
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gt: now } }],
        placements: { array_contains: [placementKey] },
        advertiser: { isActive: true },
      },
      include: { advertiser: { select: { name: true } } },
    });
    if (candidates.length === 0) return [];
    const profile = await this.profile(viewer.userId);
    const day = istDay(now);
    const capKey = (adId: string) => `ads:cap:${day}:${adId}:${viewer.key}`;
    const seen = candidates.length
      ? await this.redis.mget(...candidates.map((a) => capKey(a.id)))
      : [];
    const eligible = candidates.filter((ad, i) => {
      const targeting = adTargetingSchema.safeParse(ad.targeting);
      return (
        targeting.success &&
        matchesTargeting(targeting.data, profile) &&
        Number(seen[i] ?? 0) < ad.frequencyCap
      );
    });

    // Weighted random pick without replacement.
    const picked: typeof eligible = [];
    const pool = [...eligible];
    while (picked.length < placement.maxAds && pool.length > 0) {
      const total = pool.reduce((a, ad) => a + ad.weight, 0);
      let roll = Math.random() * total;
      const index = pool.findIndex((ad) => (roll -= ad.weight) < 0);
      picked.push(pool.splice(index === -1 ? pool.length - 1 : index, 1)[0]!);
    }
    if (picked.length && !viewer.bot) {
      const pipeline = this.redis.multi();
      for (const ad of picked) {
        pipeline.incr(capKey(ad.id)).expire(capKey(ad.id), 2 * 86_400);
        pipeline.hincrby(BUFFER_KEY, `${day}|${ad.id}|${placementKey}|i`, 1);
      }
      await pipeline.exec();
    }
    return picked.map((ad) => ({
      id: ad.id,
      title: ad.title,
      body: ad.body,
      imageUrl: ad.imageFileId ? `/v1/files/${ad.imageFileId}` : null,
      ctaLabel: ad.ctaLabel,
      advertiser: ad.advertiser.name,
      clickUrl: `/v1/public/ads/${ad.id}/click?p=${encodeURIComponent(placementKey)}&t=${this.token(ad.id, placementKey, day)}`,
    }));
  }

  /**
   * Counts a click when the token is from today or yesterday (an ad served before midnight) and
   * the viewer has not clicked this ad too often today. Returns where to send the visitor.
   */
  async click(
    adId: string,
    placement: string,
    token: string,
    viewer: Viewer,
  ): Promise<string | null> {
    const ad = await this.db.ad.findFirst({ where: { id: adId }, select: { targetUrl: true } });
    if (!ad) return null;
    const today = istDay();
    const yesterday = istDay(new Date(Date.now() - 86_400_000));
    const valid = [today, yesterday].some((d) =>
      safeEqual(this.token(adId, placement, d), token ?? ''),
    );
    if (valid && !viewer.bot) {
      const check = await this.rateLimiter.consume(
        `ad-click:${adId}:${viewer.key}`,
        CLICKS_PER_VIEWER_PER_DAY,
        86_400,
      );
      if (check.allowed) await this.redis.hincrby(BUFFER_KEY, `${today}|${adId}|${placement}|c`, 1);
    }
    return ad.targetUrl;
  }

  /** Moves buffered counts into ad_daily_stats. */
  async flush(): Promise<number> {
    const working = `${BUFFER_KEY}:flushing:${randomUUID()}`;
    try {
      await this.redis.rename(BUFFER_KEY, working);
    } catch {
      return 0; // Nothing buffered.
    }
    const entries = await this.redis.hgetall(working);
    const rows = new Map<
      string,
      { day: string; adId: string; placement: string; impressions: number; clicks: number }
    >();
    for (const [field, value] of Object.entries(entries)) {
      const [day, adId, placement, kind] = field.split('|') as [string, string, string, string];
      const key = `${day}|${adId}|${placement}`;
      const row = rows.get(key) ?? { day, adId, placement, impressions: 0, clicks: 0 };
      if (kind === 'i') row.impressions += Number(value);
      else row.clicks += Number(value);
      rows.set(key, row);
    }
    for (const r of rows.values()) {
      await this.db.$executeRaw`
        INSERT INTO ad_daily_stats (ad_id, date, placement, impressions, clicks)
        SELECT ${r.adId}::uuid, ${r.day}::date, ${r.placement}, ${r.impressions}, ${r.clicks}
        WHERE EXISTS (SELECT 1 FROM ads WHERE id = ${r.adId}::uuid)
        ON CONFLICT (ad_id, date, placement) DO UPDATE SET
          impressions = ad_daily_stats.impressions + EXCLUDED.impressions,
          clicks = ad_daily_stats.clicks + EXCLUDED.clicks,
          updated_at = now()`;
    }
    await this.redis.del(working);
    if (rows.size) this.logger.debug(`Ad counts written: ${rows.size}`);
    return rows.size;
  }
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
