import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { OutboxRelay } from './events/outbox-relay.service.js';
import { ModuleSyncService } from './modules/module-sync.service.js';
import { QueueService } from './queue/queue.service.js';
import { RUNTIME, type Runtime } from './tokens.js';

/**
 * Deterministic startup order after every module has registered its manifest, processors
 * and schedules: sync manifests to the database, then (worker processes only) start queue
 * workers and the outbox relay.
 */
@Injectable()
export class PlatformBootstrap implements OnApplicationBootstrap {
  private readonly logger = new Logger(PlatformBootstrap.name);

  constructor(
    @Inject(RUNTIME) private readonly runtime: Runtime,
    private readonly sync: ModuleSyncService,
    private readonly queues: QueueService,
    private readonly relay: OutboxRelay,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.sync.sync();
    if (this.runtime.workers) {
      await this.queues.startWorkers();
      this.relay.start();
      this.logger.log('Background workers running');
    }
  }
}
