import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type {
  CreditKind,
  Credits,
  PayableItem,
  PayableItems,
  TxHandle,
} from '../../contracts/index.js';
import { ApiError, PRISMA, type Db, type DbOrTx } from '../../core/index.js';

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'P2002';
}

/**
 * Credits (boost credits): an append-only ledger. Plans grant credits each period, members buy
 * packs, features spend them. Every entry has an idempotency key.
 */
@Injectable()
export class CreditsService implements Credits {
  constructor(@Inject(PRISMA) private readonly db: Db) {}

  async balance(userId: string, kind: CreditKind, tx?: TxHandle): Promise<number> {
    const client = (tx as DbOrTx | undefined) ?? this.db;
    const sum = await client.creditEntry.aggregate({
      where: { userId, kind },
      _sum: { delta: true },
    });
    return sum._sum.delta ?? 0;
  }

  /** Adds credits once per key. */
  async grant(
    userId: string,
    kind: CreditKind,
    input: { amount: number; reason: string; refType?: string; refId?: string; key: string },
    tx?: DbOrTx,
  ): Promise<void> {
    if (input.amount <= 0) return;
    const client = tx ?? this.db;
    const exists = await client.creditEntry.findFirst({ where: { idempotencyKey: input.key } });
    if (exists) return;
    await client.creditEntry.create({
      data: {
        userId,
        kind,
        delta: input.amount,
        reason: input.reason,
        refType: input.refType ?? null,
        refId: input.refId ?? null,
        idempotencyKey: input.key,
      },
    });
  }

  async spend(
    userId: string,
    kind: CreditKind,
    input: { amount?: number; reason: string; refType: string; refId: string; key: string },
    tx?: TxHandle,
  ): Promise<boolean> {
    const amount = input.amount ?? 1;
    const run = async (client: DbOrTx) => {
      // Serialise spends of one member: the second of two simultaneous requests waits here and
      // then sees the first one's entry (same key) or the lower balance.
      await client.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`credits:${userId}:${kind}`}))`;
      if (await client.creditEntry.findFirst({ where: { idempotencyKey: input.key } })) return true;
      if ((await this.balance(userId, kind, client)) < amount) return false;
      await client.creditEntry.create({
        data: {
          userId,
          kind,
          delta: -amount,
          reason: input.reason,
          refType: input.refType,
          refId: input.refId,
          idempotencyKey: input.key,
        },
      });
      return true;
    };
    try {
      return tx ? await run(tx as DbOrTx) : await this.db.$transaction((t) => run(t));
    } catch (error) {
      if (isUniqueViolation(error)) return true;
      throw error;
    }
  }

  /** Takes back up to `amount` unspent credits (refund of a pack). */
  async revoke(
    userId: string,
    kind: CreditKind,
    amount: number,
    key: string,
    tx: DbOrTx,
  ): Promise<number> {
    const take = Math.min(amount, Math.max(0, await this.balance(userId, kind, tx)));
    if (take > 0 && !(await tx.creditEntry.findFirst({ where: { idempotencyKey: key } }))) {
      await tx.creditEntry.create({
        data: { userId, kind, delta: -take, reason: 'REFUND', idempotencyKey: key },
      });
    }
    return take;
  }

  async history(userId: string, kind: CreditKind) {
    const rows = await this.db.creditEntry.findMany({
      where: { userId, kind },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { delta: true, reason: true, createdAt: true },
    });
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  }
}

/** Things other modules sell through checkout, by order item type. */
@Injectable()
export class PayableItemsRegistry implements PayableItems {
  private readonly items = new Map<string, PayableItem>();

  register(item: PayableItem): void {
    if (this.items.has(item.type))
      throw new Error(`Payable item "${item.type}" is already registered`);
    this.items.set(item.type, item);
  }

  get(type: string): PayableItem {
    const item = this.items.get(type);
    if (!item)
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'ITEM_NOT_FOR_SALE',
        'This item cannot be bought here',
      );
    return item;
  }
}
