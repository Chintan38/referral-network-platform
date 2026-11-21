import { Inject, Module } from '@nestjs/common';
import { ModuleRegistry, PersonalDataRegistry, PRISMA, type Db } from '../../core/index.js';
import { AnalyticsDashboardService } from './analytics-dashboard.service.js';
import { AnalyticsPreferencesService } from './analytics-preferences.service.js';
import { AnalyticsRollupService } from './analytics-rollup.service.js';
import { AnalyticsAdminService } from './analytics-admin.service.js';
import { AdminAnalyticsController, AnalyticsController } from './analytics.controller.js';
import { AnalyticsHandlers } from './analytics.handlers.js';
import { ANALYTICS_MODULE_KEY, analyticsManifest } from './analytics.manifest.js';

@Module({
  controllers: [AnalyticsController, AdminAnalyticsController],
  providers: [
    AnalyticsHandlers,
    AnalyticsRollupService,
    AnalyticsDashboardService,
    AnalyticsPreferencesService,
    AnalyticsAdminService,
  ],
  exports: [AnalyticsHandlers, AnalyticsRollupService],
})
export class AnalyticsModule {
  constructor(
    registry: ModuleRegistry,
    personalData: PersonalDataRegistry,
    handlers: AnalyticsHandlers,
    @Inject(PRISMA) db: Db,
  ) {
    registry.register(analyticsManifest);
    personalData.register({
      moduleKey: ANALYTICS_MODULE_KEY,
      // Daily totals and preferences; raw events stay internal (they hold no personal data of
      // the member beyond what the totals show).
      export: async (userId) => ({
        preferences: await db.analyticsPreference.findUnique({
          where: { userId },
          select: { weeklyReport: true, goals: true, lastReportAt: true },
        }),
        dailyStats: (
          await db.dailyStat.findMany({
            where: { ownerUserId: userId },
            orderBy: [{ date: 'asc' }, { metric: 'asc' }],
            select: { date: true, metric: true, dimension: true, value: true },
          })
        ).map((s) => ({ ...s, date: s.date.toISOString().slice(0, 10), value: Number(s.value) })),
      }),
      erase: (userId) => handlers.eraseFor(userId),
    });
  }
}
