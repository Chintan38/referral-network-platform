import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  CONTACT_ACTIONS,
  addDays,
  daysBetween,
  type AdminAnalyticsOverview,
  type AdminGroupReport,
  type GroupReportFigures,
} from '@rnp/shared';
import type { Redis } from 'ioredis';
import { MASTER_DATA, type MasterDataReader } from '../../contracts/index.js';
import { ApiError, PRISMA, REDIS, type Db } from '../../core/index.js';
import type { DashboardRange } from './analytics-dashboard.service.js';
import { PLATFORM_OWNER } from './analytics-rollup.service.js';

const CACHE_SECONDS = 300;
const ACTIVE_TYPES = ['user_active', 'user_logged_in'];

function toDate(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

/** Start of a day in India time, as a UTC instant. */
function istStart(day: string): Date {
  return new Date(Date.parse(`${day}T00:00:00Z`) - 330 * 60_000);
}

function csvCell(value: string | number): string {
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Admin and Super Admin dashboards: platform totals and group or chapter reports, from the
 * daily rollups. Aggregates only; no member is identified and no contact detail is read.
 */
@Injectable()
export class AnalyticsAdminService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(MASTER_DATA) private readonly masterData: MasterDataReader,
  ) {}

  private async cached<T>(key: string, compute: () => Promise<T>): Promise<T> {
    const hit = await this.redis.get(key);
    if (hit) return JSON.parse(hit) as T;
    const value = await compute();
    await this.redis.set(key, JSON.stringify(value), 'EX', CACHE_SECONDS);
    return value;
  }

  overview(range: DashboardRange): Promise<AdminAnalyticsOverview> {
    return this.cached(`analytics:admin:overview:${range.from}:${range.to}`, () =>
      this.computeOverview(range),
    );
  }

  private async computeOverview(range: DashboardRange): Promise<AdminAnalyticsOverview> {
    const days = daysBetween(range.from, range.to);
    const rows = await this.db.dailyStat.findMany({
      where: {
        ownerUserId: PLATFORM_OWNER,
        dimension: '',
        date: { gte: toDate(range.from), lte: toDate(range.to) },
      },
      select: { date: true, metric: true, value: true },
    });
    const byMetric = new Map<string, Map<string, number>>();
    for (const r of rows) {
      const m = byMetric.get(r.metric) ?? new Map<string, number>();
      m.set(r.date.toISOString().slice(0, 10), Number(r.value));
      byMetric.set(r.metric, m);
    }
    const on = (metric: string, day: string) => byMetric.get(metric)?.get(day) ?? 0;
    const sum = (metric: string) =>
      [...(byMetric.get(metric)?.values() ?? [])].reduce((a, v) => a + v, 0);
    const dayList = Array.from({ length: days }, (_, i) => addDays(range.from, i));

    const monthFrom = addDays(range.to, -29);
    const [[mau], [matched]] = await Promise.all([
      this.db.$queryRaw<Array<{ n: bigint }>>`
        SELECT count(DISTINCT owner_user_id) AS n FROM analytics_events
        WHERE event_type = ANY(${ACTIVE_TYPES}::text[])
          AND occurred_at >= ${istStart(monthFrom)} AND occurred_at < ${istStart(addDays(range.to, 1))}
          AND deleted_at IS NULL`,
      this.db.$queryRaw<Array<{ n: bigint }>>`
        SELECT count(DISTINCT m.entity_id) AS n
        FROM analytics_events m
        WHERE m.event_type = 'ask_matched' AND m.deleted_at IS NULL
          AND m.entity_id IN (
            SELECT p.entity_id FROM analytics_events p
            WHERE p.event_type = 'ask_posted' AND p.deleted_at IS NULL
              AND p.occurred_at >= ${istStart(range.from)}
              AND p.occurred_at < ${istStart(addDays(range.to, 1))}
          )`,
    ]);

    const asks = sum('ask_posted');
    const completed = sum('intros_completed');
    const monthlyActive = Number(mau?.n ?? 0);
    const averageDailyActive = Math.round((sum('active_users') / days) * 10) / 10;
    return {
      range: { ...range, days },
      generatedAt: new Date().toISOString(),
      users: {
        registered: sum('user_registered'),
        activeLastDay: on('active_users', range.to),
        averageDailyActive,
        monthlyActive,
        stickiness: monthlyActive > 0 ? Math.min(1, averageDailyActive / monthlyActive) : null,
        daily: dayList.map((d) => ({
          date: d,
          registered: on('user_registered', d),
          active: on('active_users', d),
        })),
      },
      network: {
        asks,
        asksMatched: Number(matched?.n ?? 0),
        matchRate: asks > 0 ? Math.min(1, Number(matched?.n ?? 0) / asks) : null,
        introductions: sum('introductions'),
        introsCompleted: completed,
        successRate: completed > 0 ? sum('intros_positive') / completed : null,
        deals: sum('deals'),
        businessValue: sum('business_value'),
        messages: sum('message_sent'),
        daily: dayList.map((d) => ({
          date: d,
          asks: on('ask_posted', d),
          introductions: on('introductions', d),
          deals: on('deals', d),
        })),
      },
      cards: {
        views: sum('card_view'),
        contactActions: CONTACT_ACTIONS.reduce((a, m) => a + sum(m), 0),
        leads: sum('lead_submitted'),
        appointments: sum('appointment_booked'),
        daily: dayList.map((d) => ({ date: d, views: on('card_view', d) })),
      },
      engagement: {
        testimonials: sum('testimonial_received'),
        points: sum('points'),
        connections: sum('connection_added'),
      },
    };
  }

  group(
    range: DashboardRange,
    scope: { groupId: string; cityId?: string; chapterId?: string },
  ): Promise<AdminGroupReport> {
    return this.cached(
      `analytics:admin:group:${scope.groupId}:${scope.cityId ?? ''}:${scope.chapterId ?? ''}:${range.from}:${range.to}`,
      () => this.computeGroup(range, scope),
    );
  }

  private async computeGroup(
    range: DashboardRange,
    scope: { groupId: string; cityId?: string; chapterId?: string },
  ): Promise<AdminGroupReport> {
    const overview = await this.masterData.groupOverview(scope.groupId);
    if (!overview) throw new ApiError(HttpStatus.NOT_FOUND, 'GROUP_NOT_FOUND', 'Group not found');
    const group = overview.group;
    const cities = group.cities.filter((c) => !scope.cityId || c.city.id === scope.cityId);
    if (scope.cityId && cities.length === 0) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'CITY_NOT_FOUND',
        'The group has no chapters in this city',
      );
    }
    const chapters = cities.flatMap((c) =>
      c.chapters.map((ch) => ({ ...ch, cityName: c.city.name })),
    );
    const chapter = scope.chapterId ? chapters.find((c) => c.id === scope.chapterId) : undefined;
    if (scope.chapterId && !chapter) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        'CHAPTER_NOT_FOUND',
        'Chapter not found in this group',
      );
    }
    const members = await this.masterData.verifiedMembersOf(scope.groupId, {
      ...(scope.cityId ? { cityId: scope.cityId } : {}),
      ...(scope.chapterId ? { chapterId: scope.chapterId } : {}),
    });
    const totals = await this.figures(members, range);
    const rows = chapter
      ? []
      : await Promise.all(
          chapters.map(async (ch) => {
            const ids = await this.masterData.verifiedMembersOf(scope.groupId, {
              chapterId: ch.id,
            });
            return {
              chapterId: ch.id,
              chapterName: ch.name,
              cityName: ch.cityName,
              ...(await this.figures(ids, range)),
            };
          }),
        );
    return {
      range: { ...range, days: daysBetween(range.from, range.to) },
      scope: {
        groupId: group.id,
        groupName: group.name,
        cityId: scope.cityId ?? null,
        cityName: scope.cityId ? (cities[0]?.city.name ?? null) : null,
        chapterId: chapter?.id ?? null,
        chapterName: chapter?.name ?? null,
      },
      totals,
      chapters: rows.sort(
        (a, b) => b.points - a.points || a.chapterName.localeCompare(b.chapterName),
      ),
    };
  }

  /** Sums the members' daily totals over the range. */
  private async figures(memberIds: string[], range: DashboardRange): Promise<GroupReportFigures> {
    const empty: GroupReportFigures = {
      members: memberIds.length,
      activeMembers: 0,
      asks: 0,
      referralsGiven: 0,
      referralsReceived: 0,
      deals: 0,
      businessValue: 0,
      cardViews: 0,
      leads: 0,
      testimonials: 0,
      points: 0,
    };
    if (memberIds.length === 0) return empty;
    const where = {
      ownerUserId: { in: memberIds },
      dimension: '',
      date: { gte: toDate(range.from), lte: toDate(range.to) },
    };
    const [sums, active] = await Promise.all([
      this.db.dailyStat.groupBy({ by: ['metric'], where, _sum: { value: true } }),
      this.db.dailyStat.findMany({
        where: { ...where, metric: { in: ACTIVE_TYPES } },
        distinct: ['ownerUserId'],
        select: { ownerUserId: true },
      }),
    ]);
    const v = (metric: string) => Number(sums.find((s) => s.metric === metric)?._sum.value ?? 0);
    return {
      ...empty,
      activeMembers: active.length,
      asks: v('ask_posted'),
      referralsGiven: v('referral_given'),
      referralsReceived: v('referral_received'),
      deals: v('business_closed'),
      businessValue: v('business_value'),
      cardViews: v('card_view'),
      leads: v('lead_submitted'),
      testimonials: v('testimonial_received'),
      points: v('points'),
    };
  }

  /** Super Admin export: the overview per day, or the group report per chapter. */
  async csv(
    report: 'overview' | 'groups',
    range: DashboardRange,
    scope: { groupId?: string; cityId?: string; chapterId?: string },
  ): Promise<string> {
    let lines: Array<Array<string | number>>;
    if (report === 'overview') {
      const o = await this.overview(range);
      lines = [
        ['date', 'registered', 'active_users', 'asks', 'introductions', 'deals', 'card_views'],
        ...o.users.daily.map((d, i) => [
          d.date,
          d.registered,
          d.active,
          o.network.daily[i]!.asks,
          o.network.daily[i]!.introductions,
          o.network.daily[i]!.deals,
          o.cards.daily[i]!.views,
        ]),
      ];
    } else {
      if (!scope.groupId) {
        throw new ApiError(HttpStatus.BAD_REQUEST, 'GROUP_REQUIRED', 'Choose a group to export');
      }
      const g = await this.group(range, {
        groupId: scope.groupId,
        cityId: scope.cityId,
        chapterId: scope.chapterId,
      });
      const columns: Array<keyof GroupReportFigures> = [
        'members',
        'activeMembers',
        'asks',
        'referralsGiven',
        'referralsReceived',
        'deals',
        'businessValue',
        'cardViews',
        'leads',
        'testimonials',
        'points',
      ];
      const label = [g.scope.groupName, g.scope.cityName, g.scope.chapterName]
        .filter(Boolean)
        .join(' / ');
      lines = [
        ['scope', 'city', ...columns],
        [label, g.scope.cityName ?? '', ...columns.map((c) => g.totals[c])],
        ...g.chapters.map((c) => [c.chapterName, c.cityName, ...columns.map((k) => c[k])]),
      ];
    }
    return lines.map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n';
  }
}
