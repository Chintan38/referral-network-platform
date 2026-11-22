import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  couponDiscount,
  couponInputSchema,
  type CouponInput,
  type CouponView,
  type OrderItemType,
} from '@rnp/shared';
import { ApiError, AuditService, PRISMA, type Db } from '../../core/index.js';

type CouponRow = {
  id: string;
  code: string;
  description: string;
  type: CouponInput['type'];
  value: number;
  maxRedemptions: number | null;
  perUserLimit: number;
  validFrom: Date | null;
  expiresAt: Date | null;
  planKeys: unknown;
  appliesTo: unknown;
  minAmountPaise: number;
  isActive: boolean;
  createdAt: Date;
};

export interface CouponCheck {
  ok: boolean;
  message: string;
  couponId: string | null;
  code: string;
  discountPaise: number;
}

/**
 * Coupons: percent or flat, validity window, total and per-member limits, plans or products
 * they apply to and a minimum amount. A redemption counts once the order is paid.
 */
@Injectable()
export class CouponsService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  /** Whether a code can be used on this purchase, and the discount (before GST). */
  async check(
    rawCode: string,
    userId: string,
    item: { type: OrderItemType; key: string; amountPaise: number },
    now = new Date(),
  ): Promise<CouponCheck> {
    const code = rawCode.trim().toUpperCase();
    const fail = (message: string): CouponCheck => ({
      ok: false,
      message,
      couponId: null,
      code,
      discountPaise: 0,
    });
    const c = (await this.db.coupon.findFirst({ where: { code } })) as CouponRow | null;
    if (!c || !c.isActive) return fail('This coupon code is not valid');
    if (c.validFrom && c.validFrom > now) return fail('This coupon is not active yet');
    if (c.expiresAt && c.expiresAt <= now) return fail('This coupon has expired');
    if (!(c.appliesTo as string[]).includes(item.type))
      return fail('This coupon cannot be used for this purchase');
    const plans = c.planKeys as string[];
    if (item.type === 'PLAN' && plans.length > 0 && !plans.includes(item.key)) {
      return fail('This coupon is for another plan');
    }
    if (item.amountPaise < c.minAmountPaise) {
      return fail(
        `This coupon needs a purchase of at least ₹${(c.minAmountPaise / 100).toFixed(0)}`,
      );
    }
    const [total, mine] = await Promise.all([
      this.db.couponRedemption.count({ where: { couponId: c.id } }),
      this.db.couponRedemption.count({ where: { couponId: c.id, userId } }),
    ]);
    if (c.maxRedemptions !== null && total >= c.maxRedemptions)
      return fail('This coupon has been used up');
    if (mine >= c.perUserLimit) return fail('You have already used this coupon');
    const discountPaise = couponDiscount(c, item.amountPaise);
    return {
      ok: true,
      message:
        discountPaise >= item.amountPaise
          ? 'Coupon applied: this purchase is free'
          : 'Coupon applied',
      couponId: c.id,
      code,
      discountPaise,
    };
  }

  async list(): Promise<CouponView[]> {
    const rows = (await this.db.coupon.findMany({ orderBy: { createdAt: 'desc' } })) as CouponRow[];
    const usage = await this.db.couponRedemption.groupBy({
      by: ['couponId'],
      _count: { _all: true },
      _sum: { discountPaise: true },
    });
    return rows.map((r) => {
      const u = usage.find((x) => x.couponId === r.id);
      return this.toView(r, u?._count._all ?? 0, u?._sum.discountPaise ?? 0);
    });
  }

  async create(adminId: string, input: unknown): Promise<CouponView> {
    const c = this.valid(input);
    if (await this.db.coupon.findFirst({ where: { code: c.code, deletedAt: undefined } })) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'COUPON_CODE_TAKEN',
        'A coupon with this code exists',
      );
    }
    const row = await this.db.coupon.create({ data: { ...this.data(c), createdById: adminId } });
    await this.audit.record({
      actorUserId: adminId,
      action: 'payments.coupon.create',
      entityType: 'coupon',
      entityId: row.id,
      metadata: { code: c.code },
    });
    return this.toView(row as CouponRow, 0, 0);
  }

  async update(adminId: string, id: string, input: unknown): Promise<CouponView> {
    const current = (await this.db.coupon.findFirst({ where: { id } })) as CouponRow | null;
    if (!current) throw new ApiError(HttpStatus.NOT_FOUND, 'COUPON_NOT_FOUND', 'Coupon not found');
    const c = this.valid({
      ...this.toView(current, 0, 0),
      ...(input as object),
      code: current.code,
    });
    const row = await this.db.coupon.update({ where: { id }, data: this.data(c) });
    await this.audit.record({
      actorUserId: adminId,
      action: 'payments.coupon.update',
      entityType: 'coupon',
      entityId: id,
      metadata: { code: current.code },
    });
    return (await this.list()).find((x) => x.id === row.id)!;
  }

  /** Usage report: who used the coupon on which order (members by name only). */
  async redemptions(id: string) {
    const rows = await this.db.couponRedemption.findMany({
      where: { couponId: id },
      orderBy: { createdAt: 'desc' },
      select: { userId: true, orderId: true, discountPaise: true, createdAt: true },
    });
    const orders = await this.db.paymentOrder.findMany({
      where: { id: { in: rows.map((r) => r.orderId) } },
      select: { id: true, number: true, totalPaise: true },
    });
    return rows.map((r) => {
      const o = orders.find((x) => x.id === r.orderId);
      return {
        userId: r.userId,
        orderNumber: o?.number ?? null,
        orderTotalPaise: o?.totalPaise ?? null,
        discountPaise: r.discountPaise,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  private data(c: CouponInput) {
    return {
      code: c.code,
      description: c.description,
      type: c.type,
      value: c.value,
      maxRedemptions: c.maxRedemptions,
      perUserLimit: c.perUserLimit,
      validFrom: c.validFrom ? new Date(c.validFrom) : null,
      expiresAt: c.expiresAt ? new Date(c.expiresAt) : null,
      planKeys: c.planKeys,
      appliesTo: c.appliesTo,
      minAmountPaise: c.minAmountPaise,
      isActive: c.isActive,
    };
  }

  private valid(input: unknown): CouponInput {
    const parsed = couponInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'COUPON_INVALID', 'The coupon is not valid', {
        errors: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
    }
    return parsed.data;
  }

  private toView(r: CouponRow, redemptions: number, discountGivenPaise: number): CouponView {
    return {
      id: r.id,
      code: r.code,
      description: r.description,
      type: r.type,
      value: r.value,
      maxRedemptions: r.maxRedemptions,
      perUserLimit: r.perUserLimit,
      validFrom: r.validFrom?.toISOString() ?? null,
      expiresAt: r.expiresAt?.toISOString() ?? null,
      planKeys: r.planKeys as string[],
      appliesTo: r.appliesTo as CouponView['appliesTo'],
      minAmountPaise: r.minAmountPaise,
      isActive: r.isActive,
      redemptions,
      discountGivenPaise,
      createdAt: r.createdAt.toISOString(),
    };
  }
}
