import { Inject, Injectable, Logger } from '@nestjs/common';
import type { DomainEvent, EventName } from '@rnp/plugin-sdk';
import type { Job } from 'bullmq';
import type { Db } from '../database/prisma.js';
import { ModuleRegistry } from '../modules/module-registry.service.js';
import { QUEUES, QueueService } from '../queue/queue.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { PRISMA } from '../tokens.js';
import { EventHandlerRegistry } from './event-handler.registry.js';

const CONSUME_JOB = 'consume';
const STUCK_AFTER_MS = 60_000;

interface ConsumeJob {
  consumptionId: string;
}

/**
 * Moves events from the outbox to consumers.
 *
 * relayOnce() claims pending outbox rows with FOR UPDATE SKIP LOCKED (safe with several
 * workers), creates one event_consumptions row per subscribed consumer of an enabled module,
 * marks the event dispatched and enqueues one BullMQ job per consumption. Each job retries with
 * exponential backoff; after the last attempt the consumption is marked FAILED and can be
 * retried from the admin panel.
 */
@Injectable()
export class OutboxRelay {
  private readonly logger = new Logger(OutboxRelay.name);
  private timer: NodeJS.Timeout | null = null;
  private stopped = true;

  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly handlers: EventHandlerRegistry,
    private readonly modules: ModuleRegistry,
    private readonly queues: QueueService,
    private readonly settings: SettingsService,
  ) {
    this.queues.registerProcessor<ConsumeJob>(QUEUES.events, CONSUME_JOB, (job) =>
      this.consume(job),
    );
  }

  start(intervalMs = 500): void {
    this.stopped = false;
    const tick = async () => {
      if (this.stopped) return;
      try {
        await this.relayOnce();
      } catch (error) {
        this.logger.error(`Outbox relay failed: ${(error as Error).message}`);
      }
      if (!this.stopped) this.timer = setTimeout(tick, intervalMs);
    };
    this.timer = setTimeout(tick, 0);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Relays one batch. Returns the number of events dispatched. */
  async relayOnce(batchSize = 100): Promise<number> {
    const enabled = await this.modules.enabledKeys();

    const dispatched = await this.db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string; name: string }>>`
        SELECT id, name FROM event_outbox
        WHERE status = 'PENDING' AND deleted_at IS NULL
        ORDER BY occurred_at
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED`;
      if (rows.length === 0) return [] as string[];

      const consumptions = rows.flatMap((row) =>
        this.handlers
          .forEvent(row.name)
          .filter((handler) => enabled.has(handler.moduleKey))
          .map((handler) => ({ eventId: row.id, consumer: handler.consumer })),
      );
      if (consumptions.length > 0) {
        await tx.eventConsumption.createMany({ data: consumptions, skipDuplicates: true });
      }
      const ids = rows.map((row) => row.id);
      await tx.eventOutbox.updateMany({
        where: { id: { in: ids } },
        data: { status: 'DISPATCHED', dispatchedAt: new Date() },
      });
      return ids;
    });

    const pending = await this.db.eventConsumption.findMany({
      where: {
        status: 'PENDING',
        OR: [
          ...(dispatched.length > 0 ? [{ eventId: { in: dispatched } }] : []),
          { updatedAt: { lt: new Date(Date.now() - STUCK_AFTER_MS) } },
        ],
      },
      select: { id: true },
      take: 1000,
    });
    for (const consumption of pending) {
      await this.enqueue(consumption.id, consumption.id);
    }
    return dispatched.length;
  }

  /** Re-queues a FAILED consumption (admin action). */
  async retry(consumptionId: string): Promise<boolean> {
    const result = await this.db.eventConsumption.updateMany({
      where: { id: consumptionId, status: 'FAILED' },
      data: { status: 'PENDING', lastError: null },
    });
    if (result.count === 0) return false;
    await this.enqueue(consumptionId, `${consumptionId}-retry-${Date.now()}`);
    return true;
  }

  private async enqueue(consumptionId: string, jobId: string): Promise<void> {
    await this.queues.add<ConsumeJob>(
      QUEUES.events,
      CONSUME_JOB,
      { consumptionId },
      {
        jobId,
        attempts: await this.settings.getNumber('events.max_attempts'),
        backoff: { type: 'exponential', delay: await this.settings.getNumber('events.backoff_ms') },
      },
    );
  }

  private async consume(job: Job<ConsumeJob>): Promise<void> {
    const consumption = await this.db.eventConsumption.findUnique({
      where: { id: job.data.consumptionId },
      include: { event: true },
    });
    if (!consumption || consumption.status === 'SUCCEEDED') return;

    const handler = this.handlers.get(consumption.consumer);
    if (!handler) {
      await this.markFailed(consumption.id, 'No handler is registered for this consumer');
      return;
    }
    if (!(await this.modules.isEnabled(handler.moduleKey))) {
      await this.markFailed(consumption.id, `Module "${handler.moduleKey}" is disabled`);
      return;
    }

    await this.db.eventConsumption.update({
      where: { id: consumption.id },
      data: { status: 'PROCESSING', attempts: { increment: 1 } },
    });

    const event: DomainEvent = {
      id: consumption.event.id,
      name: consumption.event.name as EventName,
      payload: consumption.event.payload as unknown as DomainEvent['payload'],
      occurredAt: consumption.event.occurredAt.toISOString(),
      actorUserId: consumption.event.actorUserId,
      aggregateType: consumption.event.aggregateType,
      aggregateId: consumption.event.aggregateId,
    };

    try {
      await handler.invoke(event);
      await this.db.eventConsumption.update({
        where: { id: consumption.id },
        data: { status: 'SUCCEEDED', processedAt: new Date(), lastError: null },
      });
    } catch (error) {
      const message = (error as Error).message.slice(0, 2000);
      const finalAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
      await this.db.eventConsumption.update({
        where: { id: consumption.id },
        data: { status: finalAttempt ? 'FAILED' : 'PENDING', lastError: message },
      });
      throw error;
    }
  }

  private async markFailed(id: string, reason: string): Promise<void> {
    await this.db.eventConsumption.update({
      where: { id },
      data: { status: 'FAILED', lastError: reason },
    });
  }
}
