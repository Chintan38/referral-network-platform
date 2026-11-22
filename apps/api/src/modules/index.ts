import type { DynamicModule, Type } from '@nestjs/common';
import { AdminModule } from './admin/admin.module.js';
import { AdsModule } from './ads/ads.module.js';
import { AnalyticsModule } from './analytics/analytics.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CardsModule } from './cards/cards.module.js';
import { GroupsModule } from './groups/groups.module.js';
import { MasterDataModule } from './masterdata/masterdata.module.js';
import { NetworkModule } from './network/network.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { PointsModule } from './points/points.module.js';
import { ProfilesModule } from './profiles/profiles.module.js';
import { TestimonialsModule } from './testimonials/testimonials.module.js';

/**
 * Built-in feature modules, in load order. Each module registers its manifest with the core
 * module registry; Super Admins can disable non-required modules at runtime.
 */
export const FEATURE_MODULES: Array<Type<unknown> | DynamicModule> = [
  AuthModule,
  MasterDataModule,
  ProfilesModule,
  NetworkModule,
  PointsModule,
  TestimonialsModule,
  GroupsModule,
  AdminModule,
  CardsModule,
  AnalyticsModule,
  PaymentsModule,
  AdsModule,
];
