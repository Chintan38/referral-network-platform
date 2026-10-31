import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import type { Redis } from 'ioredis';
import type { Db } from './database/prisma.js';
import { OutboxRelay } from './events/outbox-relay.service.js';
import { QueueService } from './queue/queue.service.js';
import { PRISMA, REDIS } from './tokens.js';

/** Closes resources in a safe order: relay, queue workers, database, Redis. */
@Injectable()
export class CoreShutdown implements OnApplicationShutdown {
  constructor(
    private readonly relay: OutboxRelay,
    private readonly queues: QueueService,
    @Inject(PRISMA) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    this.relay.stop();
    await this.queues.close();
    await this.db.$disconnect();
    if (this.redis.status !== 'end') await this.redis.quit();
  }
}
