import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { PRISMA, QUEUES, QueueService, REDIS, type Db } from '../../core/index.js';

export const ROLLUP_JOB = 'analytics.rollup';
const ROLLUP_EVERY_MS = 2 * 60_000;
const WATERMARK_KEY = 'analytics:rollup:watermark';
/** Events stored up to this long before the watermark are looked at again (late commits). */
const OVERLAP_MS = 2 * 60_000;
/** Owner of platform-wide totals in daily_stats. */
export const PLATFORM_OWNER = '00000000-0000-0000-0000-000000000000';

/**
 * Rolls analytics_events up into daily_stats (India time). Each run finds the owners and days
 * with new events and rebuilds those days from scratch, so it is safe to run again or late.
 */
@Injectable()
export class AnalyticsRollupService implements OnModuleInit {
  private readonly logger = new Logger(AnalyticsRollupService.name);

  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly queues: QueueService,
  ) {}

  onModuleInit(): void {
    this.queues.registerProcessor(QUEUES.maintenance, ROLLUP_JOB, () => this.rollup());
    this.queues.registerScheduler(
      QUEUES.maintenance,
      'analytics-rollup',
      ROLLUP_EVERY_MS,
      ROLLUP_JOB,
    );
  }

  /** Rebuilds every owner-day with events stored since the last run. */
  async rollup(): Promise<{ days: number; owners: number }> {
    const mark = await this.redis.get(WATERMARK_KEY);
    const since = mark ? new Date(Date.parse(mark) - OVERLAP_MS) : new Date(0);
    const touched = await this.db.$queryRaw<Array<{ day: string; owners: string[]; latest: Date }>>`
      SELECT to_char(occurred_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day,
             array_agg(DISTINCT owner_user_id::text) AS owners,
             max(created_at) AS latest
      FROM analytics_events
      WHERE created_at > ${since} AND deleted_at IS NULL
      GROUP BY 1
      ORDER BY 1`;
    let owners = 0;
    for (const t of touched) {
      await this.rebuild(t.day, t.owners);
      owners += t.owners.length;
    }
    const latest = touched.reduce<Date | null>(
      (max, t) => (!max || t.latest > max ? t.latest : max),
      null,
    );
    if (latest) await this.redis.set(WATERMARK_KEY, latest.toISOString());
    if (touched.length) this.logger.debug(`Rolled up ${touched.length} days, ${owners} owner-days`);
    return { days: touched.length, owners };
  }

  /** Recomputes one day for the given owners and the platform totals of that day. */
  async rebuild(day: string, ownerIds: string[]): Promise<void> {
    await this.db.$transaction([
      this.db.$executeRaw`
        DELETE FROM daily_stats
        WHERE date = ${day}::date
          AND owner_user_id IN (SELECT unnest(${ownerIds}::uuid[]) UNION SELECT ${PLATFORM_OWNER}::uuid)`,
      this.db.$executeRaw`
        WITH e AS (
          SELECT owner_user_id, event_type, source, device, city, anonymous_visitor_hash, meta
          FROM analytics_events
          WHERE owner_user_id = ANY(${ownerIds}::uuid[])
            AND occurred_at >= (${day}::date::timestamp AT TIME ZONE 'Asia/Kolkata')
            AND occurred_at < ((${day}::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
            AND deleted_at IS NULL
        ),
        stats AS (
          SELECT owner_user_id, event_type AS metric, '' AS dimension, count(*)::bigint AS value
          FROM e GROUP BY 1, 2
          UNION ALL
          SELECT owner_user_id, 'card_view', 'source:' || coalesce(source, 'other'), count(*)
          FROM e WHERE event_type = 'card_view' GROUP BY 1, 3
          UNION ALL
          SELECT owner_user_id, 'card_view', 'device:' || coalesce(device, 'other'), count(*)
          FROM e WHERE event_type = 'card_view' GROUP BY 1, 3
          UNION ALL
          SELECT owner_user_id, 'card_view', 'city:' || city, count(*)
          FROM e WHERE event_type = 'card_view' AND city IS NOT NULL GROUP BY 1, 3
          UNION ALL
          SELECT owner_user_id, 'card_unique_visitors', '', count(DISTINCT anonymous_visitor_hash)
          FROM e WHERE event_type = 'card_view' AND coalesce(anonymous_visitor_hash, '') <> ''
          GROUP BY 1
          UNION ALL
          SELECT owner_user_id, 'points', '', sum((meta->>'points')::bigint)
          FROM e WHERE event_type = 'points_earned' GROUP BY 1
          UNION ALL
          SELECT owner_user_id, 'points', 'rule:' || (meta->>'rule'), sum((meta->>'points')::bigint)
          FROM e WHERE event_type = 'points_earned' GROUP BY 1, 3
          UNION ALL
          SELECT owner_user_id, 'business_value', '', sum(coalesce((meta->>'value')::bigint, 0))
          FROM e WHERE event_type = 'business_closed' GROUP BY 1
          UNION ALL
          SELECT owner_user_id, 'intro_completed', 'positive', count(*)
          FROM e WHERE event_type = 'intro_completed' AND (meta->>'positive')::boolean GROUP BY 1
          UNION ALL
          SELECT owner_user_id, 'response_seconds', '', sum((meta->>'responseSeconds')::bigint)
          FROM e WHERE event_type = 'message_sent' AND meta ? 'responseSeconds' GROUP BY 1
          UNION ALL
          SELECT owner_user_id, 'response_count', '', count(*)
          FROM e WHERE event_type = 'message_sent' AND meta ? 'responseSeconds' GROUP BY 1
        )
        INSERT INTO daily_stats (owner_user_id, date, metric, dimension, value)
        SELECT owner_user_id, ${day}::date, metric, dimension, value FROM stats`,
      // Platform totals: every event type over all owners, plus figures that count each
      // introduction or deal once (both members have their own rows) and distinct active users.
      this.db.$executeRaw`
        WITH e AS (
          SELECT owner_user_id, event_type, meta
          FROM analytics_events
          WHERE occurred_at >= (${day}::date::timestamp AT TIME ZONE 'Asia/Kolkata')
            AND occurred_at < ((${day}::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
            AND deleted_at IS NULL
        ),
        stats AS (
          SELECT event_type AS metric, count(*)::bigint AS value FROM e GROUP BY 1
          UNION ALL
          SELECT 'active_users', count(DISTINCT owner_user_id)
          FROM e WHERE event_type IN ('user_active', 'user_logged_in')
          UNION ALL
          SELECT 'introductions', count(*) FROM e WHERE event_type = 'referral_given'
          UNION ALL
          SELECT 'intros_completed', count(*)
          FROM e WHERE event_type = 'intro_completed' AND meta->>'role' = 'ASKER'
          UNION ALL
          SELECT 'intros_positive', count(*)
          FROM e WHERE event_type = 'intro_completed' AND meta->>'role' = 'ASKER'
            AND (meta->>'positive')::boolean
          UNION ALL
          SELECT 'deals', count(*)
          FROM e WHERE event_type = 'business_closed' AND meta->>'role' = 'ASKER'
          UNION ALL
          SELECT 'business_value', coalesce(sum((meta->>'value')::bigint), 0)
          FROM e WHERE event_type = 'business_closed' AND meta->>'role' = 'ASKER'
          UNION ALL
          SELECT 'points', coalesce(sum((meta->>'points')::bigint), 0)
          FROM e WHERE event_type = 'points_earned'
        )
        INSERT INTO daily_stats (owner_user_id, date, metric, dimension, value)
        SELECT ${PLATFORM_OWNER}::uuid, ${day}::date, metric, '', value FROM stats WHERE value > 0`,
    ]);
  }
}
