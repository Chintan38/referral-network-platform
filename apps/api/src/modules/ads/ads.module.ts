import { Module } from '@nestjs/common';
import { ModuleRegistry } from '../../core/index.js';
import { AdsAdminService } from './ads-admin.service.js';
import { AdsServingService } from './ads-serving.service.js';
import { AdminAdsController, PublicAdsController } from './ads.controller.js';
import { adsManifest } from './ads.manifest.js';

/** Ads (feature flag: the module starts switched off). Stores no personal data. */
@Module({
  controllers: [PublicAdsController, AdminAdsController],
  providers: [AdsServingService, AdsAdminService],
})
export class AdsModule {
  constructor(registry: ModuleRegistry) {
    registry.register(adsManifest);
  }
}
