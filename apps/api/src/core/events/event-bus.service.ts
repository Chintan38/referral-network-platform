import { Inject, Injectable } from '@nestjs/common';
import type { EventName, EventPayload, PublishOptions } from '@rnp/plugin-sdk';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Db, DbOrTx } from '../database/prisma.js';
import { PRISMA } from '../tokens.js';

/**
 * Publishes domain events through the transactional outbox.
 *
 * Pass the transaction client of the change that caused the event so the event is stored
 * only when the change commits. The outbox relay delivers it to every subscribed consumer.
 */
@Injectable()
export class EventBus {
  constructor(@Inject(PRISMA) private readonly db: Db) {}

  async publish<N extends EventName>(
    tx: DbOrTx | null,
    name: N,
    payload: EventPayload<N>,
    options: PublishOptions = {},
  ): Promise<string> {
    const client = tx ?? this.db;
    const row = await client.eventOutbox.create({
      data: {
        name,
        payload: payload as unknown as Prisma.InputJsonValue,
        actorUserId: options.actorUserId ?? null,
        aggregateType: options.aggregateType ?? null,
        aggregateId: options.aggregateId ?? null,
      },
      select: { id: true },
    });
    return row.id;
  }
}
