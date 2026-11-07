import './points.events.js';
import { Global, Module } from '@nestjs/common';
import { POINTS_READER } from '../../contracts/index.js';
import { ModuleRegistry, PersonalDataRegistry } from '../../core/index.js';
import {
  AdminPointsController,
  PointsController,
  PublicLeaderboardController,
} from './points.controller.js';
import { PointsHandlers } from './points.handlers.js';
import { POINTS_MODULE_KEY, pointsManifest } from './points.manifest.js';
import { PointsService } from './points.service.js';

/** Global so the profiles module can inject the POINTS_READER contract. */
@Global()
@Module({
  controllers: [PointsController, PublicLeaderboardController, AdminPointsController],
  providers: [
    PointsService,
    PointsHandlers,
    { provide: POINTS_READER, useExisting: PointsService },
  ],
  exports: [POINTS_READER, PointsHandlers],
})
export class PointsModule {
  constructor(registry: ModuleRegistry, personalData: PersonalDataRegistry, points: PointsService) {
    registry.register(pointsManifest);
    // The ledger is append-only and holds no personal details; erasure keeps it so totals of
    // other members (and the audit trail of reversals) stay consistent.
    personalData.register({
      moduleKey: POINTS_MODULE_KEY,
      export: (userId) => points.exportFor(userId),
      erase: async () => undefined,
    });
  }
}
