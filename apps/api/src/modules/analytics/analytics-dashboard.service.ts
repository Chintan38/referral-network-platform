import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ANALYTICS_MAX_RANGE_DAYS,
  CONTACT_ACTIONS,
  GOAL_LABELS,
  addDays,
  daysBetween,
  istDate,
  type AnalyticsPreferences,
  type ContactAction,
  type GoalMetric,
  type Kpi,
  type MemberDashboard,
} from '@rnp/shared';
import type { Redis } from 'ioredis';
import {
  MASTER_DATA,
  PROFILE_DIRECTORY,
  type MasterDataReader,
  type ProfileDirectory,
} from '../../contracts/index.js';
import { ApiError, PRISMA, REDIS, UsersService, type Db } from '../../core/index.js';

const CACHE_SECONDS = 60;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** metric -> dimension -> date -> value */
type Stats = Map<string, Map<string, Map<string, number>>>;

function toDate(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

function hour12(hour: number): string {
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h} ${hour < 12 ? 'am' : 'pm'}`;
}

export interface DashboardRange {
  from: string;
  to: string;
}

/** Validates ?from=&to= (default: the last 30 days in India time). */
export function parseRange(from?: string, to?: string): DashboardRange {
  const end = to ?? istDate();
  const start = from ?? addDays(end, -29);
  if (
    !DATE.test(start) ||
    !DATE.test(end) ||
    Number.isNaN(Date.parse(start)) ||
    Number.isNaN(Date.parse(end))
  ) {
    throw new ApiError(HttpStatus.BAD_REQUEST, 'RANGE_INVALID', 'Use dates such as 2026-11-01');
  }
  const days = daysBetween(start, end);
  if (days < 1 || days > ANALYTICS_MAX_RANGE_DAYS) {
    throw new ApiError(
      HttpStatus.BAD_REQUEST,
      'RANGE_INVALID',
      `Pick a range of 1 to ${ANALYTICS_MAX_RANGE_DAYS} days`,
    );
  }
  return { from: start, to: end };
}

/**
 * The member dashboard, computed from daily rollups (never from raw visitor data) and cached
 * for a minute. Members only ever see their own numbers.
 */
@Injectable()
export class AnalyticsDashboardService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(PROFILE_DIRECTORY) private readonly directory: ProfileDirectory,
    @Inject(MASTER_DATA) private readonly masterData: MasterDataReader,
    private readonly users: UsersService,
  ) {}

  async dashboard(
    userId: string,
    range: DashboardRange,
    compare: boolean,
  ): Promise<MemberDashboard> {
    const key = `analytics:dash:${userId}:${range.from}:${range.to}:${compare ? 1 : 0}`;
    const cached = await this.redis.get(key);
    if (cached) return JSON.parse(cached) as MemberDashboard;
    const result = await this.compute(userId, range, compare);
    await this.redis.set(key, JSON.stringify(result), 'EX', CACHE_SECONDS);
    return result;
  }

  /** Daily totals for the range as CSV (one row per day). */
  async csv(userId: string, range: DashboardRange): Promise<string> {
    const stats = await this.stats(userId, range.from, range.to);
    const columns: Array<[string, (d: string) => number]> = [
      ['card_views', (d) => this.get(stats, 'card_view', '', d)],
      ['unique_visitors', (d) => this.get(stats, 'card_unique_visitors', '', d)],
      [
        'contact_actions',
        (d) => CONTACT_ACTIONS.reduce((a, m) => a + this.get(stats, m, '', d), 0),
      ],
      ...CONTACT_ACTIONS.map(
        (m) => [m, (d: string) => this.get(stats, m, '', d)] as [string, (d: string) => number],
      ),
      ['inquiries', (d) => this.get(stats, 'lead_submitted', '', d)],
      ['appointments', (d) => this.get(stats, 'appointment_booked', '', d)],
      ['messages_sent', (d) => this.get(stats, 'message_sent', '', d)],
      ['messages_received', (d) => this.get(stats, 'message_received', '', d)],
      ['referrals_given', (d) => this.get(stats, 'referral_given', '', d)],
      ['referrals_received', (d) => this.get(stats, 'referral_received', '', d)],
      ['business_closed', (d) => this.get(stats, 'business_closed', '', d)],
      ['business_value_inr', (d) => this.get(stats, 'business_value', '', d)],
      ['points', (d) => this.get(stats, 'points', '', d)],
    ];
    const lines = [['date', ...columns.map(([name]) => name)].join(',')];
    for (const day of this.days(range.from, range.to)) {
      lines.push([day, ...columns.map(([, value]) => String(value(day)))].join(','));
    }
    return lines.join('\r\n') + '\r\n';
  }

  /** A short 7-day summary for the weekly email. */
  async weekSummary(userId: string): Promise<Record<string, number>> {
    const to = addDays(istDate(), -1);
    const from = addDays(to, -6);
    const stats = await this.stats(userId, from, to);
    const sum = (metric: string) => this.sum(stats, metric, '', from, to);
    return {
      cardViews: sum('card_view'),
      contactActions: CONTACT_ACTIONS.reduce((a, m) => a + sum(m), 0),
      inquiries: sum('lead_submitted'),
      referrals: sum('referral_given') + sum('referral_received'),
      points: sum('points'),
    };
  }

  private async compute(
    userId: string,
    range: DashboardRange,
    compare: boolean,
  ): Promise<MemberDashboard> {
    const days = daysBetween(range.from, range.to);
    const previousTo = addDays(range.from, -1);
    const previousFrom = addDays(previousTo, -(days - 1));
    const [toYear, toMonth] = range.to.slice(0, 7).split('-').map(Number) as [number, number];
    const twelveMonthsFrom = new Date(Date.UTC(toYear, toMonth - 12, 1)).toISOString().slice(0, 10);
    const thisMonthFrom = `${istDate().slice(0, 7)}-01`;
    const earliest = [previousFrom, twelveMonthsFrom, thisMonthFrom].sort()[0]!;
    const latest = [range.to, istDate()].sort().reverse()[0]!;
    const [stats, insights, partners, completeness, prefs] = await Promise.all([
      this.stats(userId, earliest, latest),
      this.bestTime(userId),
      this.topPartners(userId, range),
      this.completeness(userId),
      this.db.analyticsPreference.findUnique({ where: { userId }, select: { goals: true } }),
    ]);

    const sum = (metric: string, dimension = '', from = range.from, to = range.to) =>
      this.sum(stats, metric, dimension, from, to);
    const prev = (metric: string, dimension = '') =>
      sum(metric, dimension, previousFrom, previousTo);
    const contact = (from: string, to: string) =>
      CONTACT_ACTIONS.reduce((a, m) => a + sum(m, '', from, to), 0);

    const kpi = (key: Kpi['key'], label: string, value: number, previous: number): Kpi => ({
      key,
      label,
      value,
      previous: compare ? previous : null,
      change: compare && previous > 0 ? (value - previous) / previous : null,
    });
    const kpis: Kpi[] = [
      kpi('cardViews', 'Card views', sum('card_view'), prev('card_view')),
      kpi(
        'contactActions',
        'Contact actions',
        contact(range.from, range.to),
        contact(previousFrom, previousTo),
      ),
      kpi('inquiries', 'Inquiries', sum('lead_submitted'), prev('lead_submitted')),
      kpi('appointments', 'Appointments', sum('appointment_booked'), prev('appointment_booked')),
      kpi(
        'referrals',
        'Referrals',
        sum('referral_given') + sum('referral_received'),
        prev('referral_given') + prev('referral_received'),
      ),
      kpi('points', 'Points', sum('points'), prev('points')),
    ];

    const rangeDays = this.days(range.from, range.to);
    const dimensionTotals = (metric: string, prefix: string) => {
      const out: Record<string, number> = {};
      for (const [dimension, byDay] of stats.get(metric) ?? []) {
        if (!dimension.startsWith(prefix)) continue;
        const total = rangeDays.reduce((a, d) => a + (byDay.get(d) ?? 0), 0);
        if (total > 0) out[dimension.slice(prefix.length)] = total;
      }
      return out;
    };
    const cities = Object.entries(dimensionTotals('card_view', 'city:'))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([city, views]) => ({ city, views }));
    const actions = Object.fromEntries(CONTACT_ACTIONS.map((m) => [m, sum(m)])) as Record<
      ContactAction,
      number
    >;

    const responseCount = sum('response_count');
    const months: Array<{ month: string; given: number; received: number }> = [];
    for (let i = 11; i >= 0; i -= 1) {
      const [y, m] = range.to.slice(0, 7).split('-').map(Number) as [number, number];
      const d = new Date(Date.UTC(y, m - 1 - i, 1));
      const month = d.toISOString().slice(0, 7);
      const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))
        .toISOString()
        .slice(0, 10);
      months.push({
        month,
        given: this.sum(stats, 'referral_given', '', `${month}-01`, last),
        received: this.sum(stats, 'referral_received', '', `${month}-01`, last),
      });
    }
    const completed = sum('intro_completed');
    const asksPosted = sum('ask_posted');
    const asksMatched = sum('ask_matched');

    const goals = ((prefs?.goals ?? []) as AnalyticsPreferences['goals']).map((g) => ({
      metric: g.metric,
      label: GOAL_LABELS[g.metric],
      target: g.target,
      current: this.goalValue(stats, g.metric, thisMonthFrom, istDate()),
    }));

    const views = sum('card_view');
    const suggestions: Array<{ text: string; href: string }> = [];
    if (completeness.percent < 100) {
      suggestions.push({
        text: `Complete your profile (${completeness.percent}% done)`,
        href: '/settings/profile',
      });
    }
    if (views === 0) {
      suggestions.push({
        text: 'Share your digital card link on WhatsApp to get your first views',
        href: '/card',
      });
    } else if (contact(range.from, range.to) === 0) {
      suggestions.push({
        text: 'Visitors look but do not contact you: add WhatsApp and a clear tagline to your card',
        href: '/card',
      });
    }
    if (sum('connection_added') === 0) {
      suggestions.push({
        text: 'Add a few Gives so members can ask you for introductions',
        href: '/connections',
      });
    }
    if (asksPosted === 0) {
      suggestions.push({ text: 'Post an Ask for the company you want to reach', href: '/my-asks' });
    }
    if (insights.bestDay !== null && insights.bestHour !== null) {
      suggestions.push({
        text: `Your card gets the most views on ${DAY_NAMES[insights.bestDay]}s around ${hour12(insights.bestHour)}: share it then`,
        href: '/card',
      });
    }

    return {
      range: { ...range, days, previousFrom, previousTo },
      generatedAt: new Date().toISOString(),
      kpis,
      card: {
        daily: rangeDays.map((d, i) => ({
          date: d,
          views: this.get(stats, 'card_view', '', d),
          uniqueVisitors: this.get(stats, 'card_unique_visitors', '', d),
          previousViews: compare
            ? this.get(stats, 'card_view', '', addDays(previousFrom, i))
            : null,
        })),
        actions,
        otherTaps: {
          social: sum('social_link_click'),
          website: sum('website_click'),
          share: sum('card_share'),
        },
        sources: dimensionTotals('card_view', 'source:'),
        devices: dimensionTotals('card_view', 'device:'),
        topCities: cities,
        funnel: {
          views,
          contactActions: contact(range.from, range.to),
          inquiries: sum('lead_submitted'),
          appointments: sum('appointment_booked'),
        },
      },
      communication: {
        calls: sum('call_tap'),
        whatsapp: sum('whatsapp_tap'),
        inquiries: sum('lead_submitted'),
        appointments: sum('appointment_booked'),
        messagesSent: sum('message_sent'),
        messagesReceived: sum('message_received'),
        averageResponseSeconds:
          responseCount > 0 ? Math.round(sum('response_seconds') / responseCount) : null,
      },
      referrals: {
        monthly: months,
        given: sum('referral_given'),
        received: sum('referral_received'),
        funnel: {
          matched: sum('match_received') + asksMatched,
          accepted: sum('intro_accepted'),
          closed: sum('business_closed'),
        },
        businessClosed: sum('business_closed'),
        businessValue: sum('business_value'),
        successRate: completed > 0 ? sum('intro_completed', 'positive') / completed : null,
        topPartners: partners,
      },
      points: {
        earned: sum('points'),
        daily: rangeDays.map((d) => ({ date: d, points: this.get(stats, 'points', '', d) })),
        byActivity: dimensionTotals('points', 'rule:'),
        levelChanges: sum('level_changed'),
      },
      network: {
        connectionsAdded: sum('connection_added'),
        asksPosted,
        asksMatched,
        matchRate: asksPosted > 0 ? Math.min(1, asksMatched / asksPosted) : null,
        matchesReceived: sum('match_received'),
        profileCompleteness: completeness,
      },
      insights: { ...insights, suggestions: suggestions.slice(0, 5), goals },
    };
  }

  private goalValue(stats: Stats, metric: GoalMetric, from: string, to: string): number {
    if (metric === 'contact_actions') {
      return CONTACT_ACTIONS.reduce((a, m) => a + this.sum(stats, m, '', from, to), 0);
    }
    return this.sum(stats, metric, '', from, to);
  }

  private async stats(userId: string, from: string, to: string): Promise<Stats> {
    const rows = await this.db.dailyStat.findMany({
      where: { ownerUserId: userId, date: { gte: toDate(from), lte: toDate(to) } },
      select: { date: true, metric: true, dimension: true, value: true },
    });
    const stats: Stats = new Map();
    for (const r of rows) {
      const byDimension = stats.get(r.metric) ?? new Map<string, Map<string, number>>();
      const byDay = byDimension.get(r.dimension) ?? new Map<string, number>();
      byDay.set(r.date.toISOString().slice(0, 10), Number(r.value));
      byDimension.set(r.dimension, byDay);
      stats.set(r.metric, byDimension);
    }
    return stats;
  }

  private get(stats: Stats, metric: string, dimension: string, day: string): number {
    return stats.get(metric)?.get(dimension)?.get(day) ?? 0;
  }

  private sum(stats: Stats, metric: string, dimension: string, from: string, to: string): number {
    let total = 0;
    for (const [day, value] of stats.get(metric)?.get(dimension) ?? []) {
      if (day >= from && day <= to) total += value;
    }
    return total;
  }

  private days(from: string, to: string): string[] {
    return Array.from({ length: daysBetween(from, to) }, (_, i) => addDays(from, i));
  }

  /** Busiest weekday and hour of card views over the last 90 days (India time). */
  private async bestTime(
    userId: string,
  ): Promise<{ bestDay: number | null; bestHour: number | null }> {
    const since = new Date(Date.now() - 90 * 86_400_000);
    const [day] = await this.db.$queryRaw<Array<{ dow: number; n: bigint }>>`
      SELECT extract(dow FROM occurred_at AT TIME ZONE 'Asia/Kolkata')::int AS dow, count(*) AS n
      FROM analytics_events
      WHERE owner_user_id = ${userId}::uuid AND event_type = 'card_view'
        AND occurred_at >= ${since} AND deleted_at IS NULL
      GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 1`;
    const [hour] = await this.db.$queryRaw<Array<{ h: number; n: bigint }>>`
      SELECT extract(hour FROM occurred_at AT TIME ZONE 'Asia/Kolkata')::int AS h, count(*) AS n
      FROM analytics_events
      WHERE owner_user_id = ${userId}::uuid AND event_type = 'card_view'
        AND occurred_at >= ${since} AND deleted_at IS NULL
      GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 1`;
    // Too few views say nothing about timing.
    const enough = (n: bigint | undefined) => Number(n ?? 0) >= 3;
    return {
      bestDay: day && enough(day.n) ? day.dow : null,
      bestHour: hour && enough(hour.n) ? hour.h : null,
    };
  }

  /**
   * Members the user was introduced to most often in the range. Only accepted introductions
   * count: both sides agreed to the introduction, so both already know each other.
   */
  private async topPartners(
    userId: string,
    range: DashboardRange,
  ): Promise<MemberDashboard['referrals']['topPartners']> {
    const rows = await this.db.$queryRaw<Array<{ partner: string; n: bigint }>>`
      SELECT meta->>'partnerId' AS partner, count(*) AS n
      FROM analytics_events
      WHERE owner_user_id = ${userId}::uuid
        AND event_type IN ('referral_given', 'referral_received')
        AND meta ? 'partnerId'
        AND occurred_at >= (${range.from}::date::timestamp AT TIME ZONE 'Asia/Kolkata')
        AND occurred_at < ((${range.to}::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
        AND deleted_at IS NULL
      GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 5`;
    if (rows.length === 0) return [];
    const people = await this.directory.summaries(rows.map((r) => r.partner));
    return rows.flatMap((r) => {
      const person = people.get(r.partner);
      return person ? [{ userId: r.partner, name: person.name, introductions: Number(r.n) }] : [];
    });
  }

  private async completeness(userId: string): Promise<{ percent: number; missing: string[] }> {
    const [profile, companies, categories] = await Promise.all([
      this.users.profiles([userId]).then((m) => m.get(userId)),
      this.masterData.primaryCompanies([userId]),
      this.masterData.categoriesOf([userId]),
    ]);
    const checks: Array<[string, boolean]> = [
      ['Name', Boolean(profile?.fullName)],
      ['Photo', Boolean(profile?.photoFileId)],
      ['Designation', Boolean(profile?.designation)],
      ['City', Boolean(profile?.cityId)],
      ['About you', Boolean(profile?.bio)],
      ['Languages', (profile?.languages.length ?? 0) > 0],
      ['Company', companies.has(userId)],
      ['Business categories', (categories.get(userId)?.length ?? 0) > 0],
    ];
    const done = checks.filter(([, ok]) => ok).length;
    return {
      percent: Math.round((done / checks.length) * 100),
      missing: checks.filter(([, ok]) => !ok).map(([name]) => name),
    };
  }
}
