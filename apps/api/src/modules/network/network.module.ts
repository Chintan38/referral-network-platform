import './network.events.js';
import { Global, Module } from '@nestjs/common';
import { NETWORK_RELATIONS } from '../../contracts/index.js';
import { ModuleRegistry } from '../../core/index.js';
import { AsksService } from './asks.service.js';
import { BrowseService } from './browse.service.js';
import { ConnectionsService } from './connections.service.js';
import { IntroductionsService } from './introductions.service.js';
import { MagicAskService } from './magic-ask.service.js';
import { MatchingService } from './matching.service.js';
import { NetworkRelationsService } from './network-relations.service.js';
import {
  AsksController,
  BrowseController,
  ConnectionsController,
  IntroductionsController,
  MagicAskController,
  MatchesController,
  NetworkSummaryController,
  PublicNetworkController,
} from './network.controller.js';
import { NetworkHandlers } from './network.handlers.js';
import { NetworkModeration } from './network.moderation.js';
import { networkManifest } from './network.manifest.js';
import { NetworkNotifier } from './network.notifier.js';
import { NetworkViews } from './network.views.js';

/** Global so the profiles module can inject the NETWORK_RELATIONS contract. */
@Global()
@Module({
  controllers: [
    NetworkSummaryController,
    BrowseController,
    ConnectionsController,
    AsksController,
    MatchesController,
    IntroductionsController,
    PublicNetworkController,
    MagicAskController,
  ],
  providers: [
    NetworkViews,
    NetworkNotifier,
    MatchingService,
    ConnectionsService,
    IntroductionsService,
    AsksService,
    BrowseService,
    MagicAskService,
    NetworkRelationsService,
    NetworkHandlers,
    NetworkModeration,
    { provide: NETWORK_RELATIONS, useExisting: NetworkRelationsService },
  ],
  exports: [NETWORK_RELATIONS],
})
export class NetworkModule {
  constructor(registry: ModuleRegistry) {
    registry.register(networkManifest);
  }
}
