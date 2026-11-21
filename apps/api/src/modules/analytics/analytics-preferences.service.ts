import { HttpStatus, Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { Redis } from 'ioredis';
import {
  analyticsPreferencesSchema,
  type AnalyticsPreferences,
  type AnalyticsPreferencesView,
} from '@rnp/shared';
import {
  ApiError,
  ENV,
  NotificationsService,
  PRISMA,
  QUEUES,
  QueueService,
  REDIS,
  UsersService,
  type Db,
  type Env,
} from '../../core/index.js';
import { AnalyticsDashboardService } from './analytics-dashboard.service.js';

export const WEEKLY_REPORT_JOB = 'analytics.weekly-report';
const CHECK_EVERY_MS = 60 * 60_000;
/** Reports go out on Mondays from 09:00 India time. */
const REPORT_WEEKDAY = 1;
const REPORT_HOUR = 9;
const MIN_GAP_MS = 6 * 86_400_000;
const BATCH = 200;

/** Monday 09:00 IST or later, in the same week. */
function reportTime(now: Date): boolean {
  const ist = new Date(now.getTime() + 330 * 60_000);
  return ist.getUTCDay() === REPORT_WEEKDAY && ist.getUTCHours() >= REPORT_HOUR;
}

/** Dashboard preferences (monthly goals, weekly email report) and sending the report. */
@Injectable()
export class AnalyticsPreferencesService implements OnModuleInit {
  private readonly logger = new Logger(AnalyticsPreferencesService.name);

  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly dashboard: AnalyticsDashboardService,
    private readonly notifications: NotificationsService,
    private readonly users: UsersService,
    private readonly queues: QueueService,
  ) {}

  onModuleInit(): void {
    this.queues.registerProcessor(QUEUES.maintenance, WEEKLY_REPORT_JOB, () =>
      this.sendWeeklyReports(),
    );
    this.queues.registerScheduler(
      QUEUES.maintenance,
      'analytics-weekly-report',
      CHECK_EVERY_MS,
      WEEKLY_REPORT_JOB,
    );
  }

  async get(userId: string): Promise<AnalyticsPreferencesView> {
    const row = await this.db.analyticsPreference.findUnique({ where: { userId } });
    return {
      weeklyReport: row?.weeklyReport ?? false,
      goals: (row?.goals ?? []) as AnalyticsPreferences['goals'],
      lastReportAt: row?.lastReportAt?.toISOString() ?? null,
    };
  }

  async set(userId: string, input: unknown): Promise<AnalyticsPreferencesView> {
    const parsed = analyticsPreferencesSchema.safeParse(input);
    if (!parsed.success) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'PREFERENCES_INVALID', 'Check the goals', {
        errors: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
    }
    const data = { weeklyReport: parsed.data.weeklyReport, goals: parsed.data.goals as object };
    await this.db.analyticsPreference.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    // Goals show on the dashboard: drop the member's cached dashboards.
    const keys = await this.redis.keys(`analytics:dash:${userId}:*`);
    if (keys.length) await this.redis.del(...keys);
    return this.get(userId);
  }

  /**
   * Sends the weekly report to members who turned it on. Runs hourly; acts on Monday mornings
   * (India time) and never sends one member two reports in the same week. `force` skips the
   * day check (tests and manual runs).
   */
  async sendWeeklyReports(now = new Date(), force = false): Promise<number> {
    if (!force && !reportTime(now)) return 0;
    const due = await this.db.analyticsPreference.findMany({
      where: {
        weeklyReport: true,
        OR: [
          { lastReportAt: null },
          { lastReportAt: { lt: new Date(now.getTime() - MIN_GAP_MS) } },
        ],
      },
      select: { userId: true },
      take: BATCH,
    });
    let sent = 0;
    const link = `${this.env.PUBLIC_BASE_URL.replace(/\/$/, '')}/dashboard`;
    for (const { userId } of due) {
      const [email, profile] = await Promise.all([
        this.users.emailOf(userId),
        this.users.profiles([userId]).then((m) => m.get(userId)),
      ]);
      await this.db.analyticsPreference.update({ where: { userId }, data: { lastReportAt: now } });
      if (!email || !profile?.active) continue;
      const summary = await this.dashboard.weekSummary(userId);
      await this.notifications.send(
        {
          channel: 'EMAIL',
          templateKey: 'analytics.weekly_report',
          recipient: { userId, email },
          variables: {
            ...Object.fromEntries(Object.entries(summary).map(([k, v]) => [k, String(v)])),
            link,
          },
          data: { href: '/dashboard' },
        },
        { dedupeKey: `weekly-report-${userId}-${now.toISOString().slice(0, 10)}` },
      );
      sent += 1;
    }
    if (sent) this.logger.log(`Weekly reports sent: ${sent}`);
    return sent;
  }
}
