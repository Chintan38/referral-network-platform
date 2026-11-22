import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  checkoutSchema,
  formatRupees,
  gstBreakdown,
  manualPaymentSchema,
  billingDetailsSchema,
  BOOST_PACK_KEY,
  type OrderItemType,
  type AdminOrderView,
  type BillingDetails,
  type NextAction,
  type OrderStatus,
  type OrderView,
  type PaymentView,
  type QuoteView,
  type TaxBreakdown,
} from '@rnp/shared';
import { PROFILE_DIRECTORY, type ProfileDirectory } from '../../contracts/index.js';
import {
  ApiError,
  AuditService,
  ENV,
  EventBus,
  FilesService,
  NotificationsService,
  PRISMA,
  SettingsService,
  UsersService,
  type Db,
  type Env,
  type UploadedImageFile,
} from '../../core/index.js';
import { CouponsService } from './coupons.service.js';
import { CreditsService, PayableItemsRegistry } from './credits.service.js';
import { InvoicesService, nextNumber } from './invoices.service.js';
import { paymentsSettings as S } from './payments.manifest.js';
import { PlansService } from './plans.service.js';
import { PaymentProviderRegistry, type ProviderOrder } from './providers/provider.js';
import { RazorpayProvider } from './providers/builtin.providers.js';
import { PluginProviderAdapter } from './providers/plugin.providers.js';
import { SubscriptionsService } from './subscriptions.service.js';

interface PricedItem {
  type: OrderItemType;
  key: string;
  name: string;
  description: string;
  orderDescription: string;
  amountPaise: number;
}

/** Credits in a pack order key such as "boost-pack:5". */
function packCredits(itemKey: string): number {
  return Number(itemKey.split(':')[1] ?? 0) || 0;
}

const orderInclude = {
  payments: { orderBy: { createdAt: 'asc' as const } },
  invoice: { select: { number: true } },
} as const;

type OrderRow = {
  id: string;
  number: string;
  userId: string;
  itemType: string;
  itemKey: string;
  description: string;
  status: OrderStatus;
  provider: string;
  subtotalPaise: number;
  discountPaise: number;
  taxablePaise: number;
  gstRate: unknown;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
  couponId: string | null;
  couponCode: string | null;
  billing: unknown;
  providerRef: string | null;
  paidAt: Date | null;
  createdAt: Date;
  payments: Array<{
    id: string;
    provider: string;
    method: string | null;
    amountPaise: number;
    status: PaymentView['status'];
    reference: string | null;
    screenshotFileId: string | null;
    note: string | null;
    rejectionReason: string | null;
    createdAt: Date;
    reviewedAt: Date | null;
  }>;
  invoice: { number: string } | null;
};

function invalid(
  code: string,
  error: { issues: Array<{ path: PropertyKey[]; message: string }> },
): ApiError {
  return new ApiError(HttpStatus.BAD_REQUEST, code, 'Some details are not valid', {
    errors: error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
  });
}

/**
 * Checkout and orders: price and GST worked out once and fixed on the order, payment through a
 * provider, and one place (`markPaid`) that activates what was bought, records the coupon and
 * issues the invoice, in a single transaction.
 */
@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    @Inject(PROFILE_DIRECTORY) private readonly directory: ProfileDirectory,
    private readonly plans: PlansService,
    private readonly coupons: CouponsService,
    private readonly subscriptions: SubscriptionsService,
    private readonly invoices: InvoicesService,
    private readonly providers: PaymentProviderRegistry,
    private readonly razorpay: RazorpayProvider,
    private readonly settings: SettingsService,
    private readonly events: EventBus,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly users: UsersService,
    private readonly files: FilesService,
    private readonly credits: CreditsService,
    private readonly payables: PayableItemsRegistry,
  ) {}

  /* Pricing */

  /** What is being bought: name, order description and price before GST. */
  private async item(userId: string, type: OrderItemType, key: string): Promise<PricedItem> {
    if (type === 'PLAN') {
      const plan = await this.plans.byKey(key);
      if (plan.interval === 'NONE') {
        throw new ApiError(
          HttpStatus.BAD_REQUEST,
          'PLAN_IS_FREE',
          'The free plan needs no purchase',
        );
      }
      return {
        type,
        key: plan.key,
        name: plan.name,
        description: plan.description,
        orderDescription: `${plan.name} plan`,
        amountPaise: plan.pricePaise,
      };
    }
    if (type === 'CREDITS') {
      const [credits, price] = await Promise.all([
        this.settings.getNumber(S.boostPackCredits),
        this.settings.getNumber(S.boostPackPricePaise),
      ]);
      if (key !== BOOST_PACK_KEY || credits <= 0 || price <= 0) {
        throw new ApiError(
          HttpStatus.BAD_REQUEST,
          'ITEM_NOT_FOR_SALE',
          'Boost credits are not on sale',
        );
      }
      return {
        type,
        key: `${BOOST_PACK_KEY}:${credits}`,
        name: `${credits} boost credits`,
        description:
          'Each credit boosts one Ask for a week: it reaches more members and is listed first.',
        orderDescription: `${credits} boost credits`,
        amountPaise: price,
      };
    }
    const described = await this.payables.get(type).describe(userId, key);
    if (!described) {
      throw new ApiError(HttpStatus.CONFLICT, 'ITEM_NOT_PAYABLE', 'This cannot be paid now');
    }
    return {
      type,
      key,
      name: described.name,
      description: described.description,
      orderDescription: described.name,
      amountPaise: described.amountPaise,
    };
  }

  private async price(
    userId: string,
    ref: { type: OrderItemType; key: string },
    couponCode: string | undefined,
    buyerState: string | null,
  ) {
    const item = await this.item(userId, ref.type, ref.key);
    let coupon: Awaited<ReturnType<CouponsService['check']>> | null = null;
    if (couponCode?.trim()) {
      if (!(await this.settings.getBoolean(S.couponsEnabled))) {
        coupon = {
          ok: false,
          message: 'Coupons are not accepted right now',
          couponId: null,
          code: couponCode.trim().toUpperCase(),
          discountPaise: 0,
        };
      } else {
        coupon = await this.coupons.check(couponCode, userId, {
          type: item.type,
          key: item.type === 'PLAN' ? item.key : ref.key,
          amountPaise: item.amountPaise,
        });
      }
    }
    const tax = gstBreakdown({
      subtotalPaise: item.amountPaise,
      discountPaise: coupon?.ok ? coupon.discountPaise : 0,
      gstRate: await this.settings.getNumber(S.gstRate),
      sellerState: (await this.settings.getString(S.sellerState)) || null,
      buyerState,
    });
    return { item, coupon, tax };
  }

  async quote(
    userId: string,
    input: {
      itemType?: OrderItemType;
      itemKey?: string;
      planKey?: string;
      couponCode?: string;
      state?: string;
    },
  ): Promise<QuoteView> {
    const key = input.itemKey ?? input.planKey;
    if (!key) throw new ApiError(HttpStatus.BAD_REQUEST, 'ITEM_REQUIRED', 'Choose what to buy');
    const { item, coupon, tax } = await this.price(
      userId,
      { type: input.itemType ?? 'PLAN', key },
      input.couponCode,
      input.state ?? null,
    );
    const providers = await this.providers.availableFor(tax.totalPaise);
    return {
      item: { type: item.type, key: item.key, name: item.name, description: item.description },
      tax,
      coupon: coupon ? { code: coupon.code, ok: coupon.ok, message: coupon.message } : null,
      providers: providers.map((p) => ({ key: p.key, label: p.label, description: p.description })),
    };
  }

  /* Checkout */

  async checkout(userId: string, input: unknown): Promise<OrderView> {
    const parsed = checkoutSchema.safeParse(input);
    if (!parsed.success) throw invalid('CHECKOUT_INVALID', parsed.error);
    const c = parsed.data;
    const { item, coupon, tax } = await this.price(
      userId,
      { type: c.itemType, key: (c.itemKey ?? c.planKey)! },
      c.couponCode,
      c.billing.state,
    );
    if (coupon && !coupon.ok) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'COUPON_NOT_VALID', coupon.message);
    }
    const provider = this.providers.get(c.provider);
    if (!provider || !provider.accepts(tax.totalPaise) || !(await provider.available())) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'PROVIDER_NOT_AVAILABLE',
        'Choose another way to pay',
      );
    }
    const year = new Date(Date.now() + 330 * 60_000).getUTCFullYear();
    const order = await this.db.$transaction(async (tx) => {
      const n = await nextNumber(tx, `order-${year}`);
      return tx.paymentOrder.create({
        data: {
          number: `ORD-${year}-${String(n).padStart(6, '0')}`,
          userId,
          itemType: item.type,
          itemKey: item.key,
          description: item.orderDescription,
          provider: provider.key,
          ...this.amounts(tax),
          couponId: coupon?.couponId ?? null,
          couponCode: coupon?.ok ? coupon.code : null,
          billing: c.billing as object,
        },
      });
    });
    await this.audit.record({
      actorUserId: userId,
      action: 'payments.order.create',
      entityType: 'payment_order',
      entityId: order.id,
      metadata: {
        number: order.number,
        item: `${item.type}:${item.key}`,
        totalPaise: tax.totalPaise,
        provider: provider.key,
      },
    });

    const buyer = await this.buyer(userId, c.billing);
    try {
      const started = await provider.createOrder(this.providerOrder(order), buyer);
      if (started.providerRef) {
        await this.db.paymentOrder.update({
          where: { id: order.id },
          data: { providerRef: started.providerRef },
        });
      }
    } catch (error) {
      await this.db.paymentOrder.update({ where: { id: order.id }, data: { status: 'CANCELLED' } });
      throw error;
    }
    if (provider.key === 'free') {
      await this.markPaid(order.id, {
        provider: 'free',
        method: coupon?.ok ? 'COUPON' : null,
        reference: coupon?.code ?? null,
        actorId: userId,
      });
    }
    return this.mine(userId, order.id);
  }

  async mine(userId: string, id: string): Promise<OrderView> {
    const row = (await this.db.paymentOrder.findFirst({
      where: { id, userId },
      include: orderInclude,
    })) as OrderRow | null;
    if (!row) throw this.notFound();
    return this.toView(row);
  }

  async listFor(userId: string): Promise<OrderView[]> {
    const rows = (await this.db.paymentOrder.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: orderInclude,
    })) as OrderRow[];
    return Promise.all(rows.map((r) => this.toView(r)));
  }

  async cancel(userId: string, id: string): Promise<OrderView> {
    const updated = await this.db.paymentOrder.updateMany({
      where: { id, userId, status: 'PENDING' },
      data: { status: 'CANCELLED' },
    });
    if (!updated.count) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'ORDER_NOT_CANCELLABLE',
        'Only an order waiting for payment can be cancelled',
      );
    }
    return this.mine(userId, id);
  }

  /* Manual payments */

  async uploadScreenshot(file: UploadedImageFile): Promise<{ fileId: string; url: string }> {
    const id = await this.files.saveImage(file);
    return { fileId: id, url: `/v1/files/${id}` };
  }

  async submitManual(userId: string, orderId: string, input: unknown): Promise<OrderView> {
    const parsed = manualPaymentSchema.safeParse(input);
    if (!parsed.success) throw invalid('PAYMENT_INVALID', parsed.error);
    const p = parsed.data;
    const order = await this.db.paymentOrder.findFirst({ where: { id: orderId, userId } });
    if (!order) throw this.notFound();
    if (order.provider !== 'manual' || order.status !== 'PENDING') {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'ORDER_NOT_PAYABLE',
        order.status === 'AWAITING_APPROVAL'
          ? 'Your payment is already being checked'
          : 'This order cannot take a payment now',
      );
    }
    await this.db.$transaction(async (tx) => {
      const moved = await tx.paymentOrder.updateMany({
        where: { id: orderId, status: 'PENDING' },
        data: { status: 'AWAITING_APPROVAL' },
      });
      if (!moved.count)
        throw new ApiError(
          HttpStatus.CONFLICT,
          'ORDER_NOT_PAYABLE',
          'This order cannot take a payment now',
        );
      await tx.payment.create({
        data: {
          orderId,
          provider: 'manual',
          method: p.method,
          amountPaise: order.totalPaise,
          reference: p.reference,
          screenshotFileId: p.screenshotFileId ?? null,
          note: p.note ?? null,
        },
      });
    });
    await this.audit.record({
      actorUserId: userId,
      action: 'payments.manual.submit',
      entityType: 'payment_order',
      entityId: orderId,
      metadata: { method: p.method, reference: p.reference },
    });
    await this.notify(
      userId,
      'payments.manual_received',
      { reference: p.reference, orderNumber: order.number, amount: formatRupees(order.totalPaise) },
      `manual-${orderId}-${p.reference}`,
    );
    return this.mine(userId, orderId);
  }

  async approve(adminId: string, paymentId: string): Promise<AdminOrderView> {
    const payment = await this.db.payment.findFirst({
      where: { id: paymentId },
      include: { order: true },
    });
    if (!payment)
      throw new ApiError(HttpStatus.NOT_FOUND, 'PAYMENT_NOT_FOUND', 'Payment not found');
    if (payment.status !== 'PENDING' || payment.order.status !== 'AWAITING_APPROVAL') {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'PAYMENT_NOT_PENDING',
        'This payment was already handled',
      );
    }
    await this.markPaid(payment.orderId, { paymentId, actorId: adminId });
    await this.audit.record({
      actorUserId: adminId,
      action: 'payments.manual.approve',
      entityType: 'payment',
      entityId: paymentId,
      metadata: { order: payment.order.number },
    });
    return this.adminOne(payment.orderId);
  }

  async reject(adminId: string, paymentId: string, reason: string): Promise<AdminOrderView> {
    const payment = await this.db.payment.findFirst({
      where: { id: paymentId },
      include: { order: true },
    });
    if (!payment)
      throw new ApiError(HttpStatus.NOT_FOUND, 'PAYMENT_NOT_FOUND', 'Payment not found');
    if (payment.status !== 'PENDING') {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'PAYMENT_NOT_PENDING',
        'This payment was already handled',
      );
    }
    await this.db.$transaction([
      this.db.payment.update({
        where: { id: paymentId },
        data: {
          status: 'REJECTED',
          rejectionReason: reason,
          reviewedById: adminId,
          reviewedAt: new Date(),
        },
      }),
      this.db.paymentOrder.updateMany({
        where: { id: payment.orderId, status: 'AWAITING_APPROVAL' },
        data: { status: 'PENDING' },
      }),
    ]);
    await this.audit.record({
      actorUserId: adminId,
      action: 'payments.manual.reject',
      entityType: 'payment',
      entityId: paymentId,
      metadata: { order: payment.order.number, reason },
    });
    await this.notify(
      payment.order.userId,
      'payments.rejected',
      { orderNumber: payment.order.number, reason },
      `rejected-${paymentId}`,
    );
    return this.adminOne(payment.orderId);
  }

  /* Razorpay */

  async razorpayVerify(
    userId: string,
    orderId: string,
    input: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string },
  ): Promise<OrderView> {
    const order = await this.db.paymentOrder.findFirst({ where: { id: orderId, userId } });
    if (!order) throw this.notFound();
    if (order.status === 'PAID') return this.mine(userId, orderId);
    if (order.provider !== 'razorpay' || order.providerRef !== input.razorpayOrderId) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'PAYMENT_MISMATCH',
        'This payment is for another order',
      );
    }
    if (
      !(await this.razorpay.verifyCheckout(
        input.razorpayOrderId,
        input.razorpayPaymentId,
        input.razorpaySignature,
      ))
    ) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'SIGNATURE_INVALID',
        'The payment could not be verified',
      );
    }
    await this.markPaid(orderId, {
      provider: 'razorpay',
      method: 'ONLINE',
      reference: input.razorpayPaymentId,
      actorId: userId,
    });
    return this.mine(userId, orderId);
  }

  /** Razorpay webhook: confirms payments even if the member closed the page. */
  async razorpayWebhook(
    rawBody: Buffer | undefined,
    signature: string | undefined,
  ): Promise<{ ok: true }> {
    if (!rawBody || !signature || !(await this.razorpay.verifyWebhook(rawBody, signature))) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'SIGNATURE_INVALID', 'Invalid signature');
    }
    const body = JSON.parse(rawBody.toString('utf8')) as {
      event?: string;
      payload?: { payment?: { entity?: { id?: string; order_id?: string; amount?: number } } };
    };
    const entity = body.payload?.payment?.entity;
    if (
      !['payment.captured', 'order.paid'].includes(body.event ?? '') ||
      !entity?.order_id ||
      !entity.id
    )
      return { ok: true };
    const order = await this.db.paymentOrder.findFirst({
      where: { provider: 'razorpay', providerRef: entity.order_id },
    });
    if (!order || order.status === 'PAID') return { ok: true };
    if (entity.amount !== undefined && entity.amount !== order.totalPaise) {
      this.logger.warn(
        `Razorpay amount ${entity.amount} differs from order ${order.number} (${order.totalPaise})`,
      );
      return { ok: true };
    }
    await this.markPaid(order.id, {
      provider: 'razorpay',
      method: 'ONLINE',
      reference: entity.id,
      actorId: null,
    });
    return { ok: true };
  }

  /**
   * A payment notification for a plugin provider: the plugin checks it, then the order whose
   * provider reference matches is confirmed when the amount equals its total.
   */
  async providerCallback(
    key: string,
    input: {
      headers: Record<string, string | undefined>;
      rawBody: Buffer | undefined;
      query: Record<string, string>;
    },
  ): Promise<{ ok: true }> {
    const provider = this.providers.get(key);
    if (!(provider instanceof PluginProviderAdapter) || !(await provider.available())) {
      throw new ApiError(HttpStatus.NOT_FOUND, 'PROVIDER_NOT_FOUND', 'Unknown payment provider');
    }
    const result = await provider.handleCallback(input);
    if (result.status !== 'paid') return { ok: true };
    const order = await this.db.paymentOrder.findFirst({
      where: { provider: key, providerRef: result.providerRef },
    });
    if (!order || order.status === 'PAID') return { ok: true };
    if (result.amountPaise !== order.totalPaise) {
      this.logger.warn(
        `${key}: amount ${result.amountPaise} differs from order ${order.number} (${order.totalPaise})`,
      );
      return { ok: true };
    }
    await this.markPaid(order.id, {
      provider: key,
      method: 'ONLINE',
      reference: result.reference,
      actorId: null,
    });
    return { ok: true };
  }

  /* Paid */

  /**
   * Marks an order paid exactly once: payment recorded, coupon counted, plan activated, invoice
   * issued, event published. Safe to call twice (webhook and checkout both confirm).
   */
  async markPaid(
    orderId: string,
    how: {
      paymentId?: string;
      provider?: string;
      method?: string | null;
      reference?: string | null;
      actorId: string | null;
    },
  ): Promise<void> {
    const now = new Date();
    const result = await this.db.$transaction(async (tx) => {
      const moved = await tx.paymentOrder.updateMany({
        where: { id: orderId, status: { in: ['PENDING', 'AWAITING_APPROVAL'] } },
        data: { status: 'PAID', paidAt: now },
      });
      if (!moved.count) return null;
      const order = await tx.paymentOrder.findUniqueOrThrow({ where: { id: orderId } });
      if (how.paymentId) {
        await tx.payment.update({
          where: { id: how.paymentId },
          data: { status: 'SUCCEEDED', reviewedById: how.actorId, reviewedAt: now },
        });
      } else {
        await tx.payment.create({
          data: {
            orderId,
            provider: how.provider ?? order.provider,
            method: how.method ?? null,
            amountPaise: order.totalPaise,
            status: 'SUCCEEDED',
            reference: how.reference ?? null,
          },
        });
      }
      if (order.couponId) {
        await tx.couponRedemption.create({
          data: {
            couponId: order.couponId,
            userId: order.userId,
            orderId,
            discountPaise: order.discountPaise,
          },
        });
      }
      if (order.itemType === 'PLAN') {
        const plan = await this.plans.byKey(order.itemKey, { activeOnly: false });
        await this.subscriptions.activateFromOrder(tx, order.userId, plan, orderId, now);
        await this.credits.grant(
          order.userId,
          'BOOST',
          {
            amount: plan.limits.boostCredits,
            reason: 'PLAN',
            refType: 'payment_order',
            refId: orderId,
            key: `plan-order-${orderId}`,
          },
          tx,
        );
      } else if (order.itemType === 'CREDITS') {
        await this.credits.grant(
          order.userId,
          'BOOST',
          {
            amount: packCredits(order.itemKey),
            reason: 'PURCHASE',
            refType: 'payment_order',
            refId: orderId,
            key: `pack-order-${orderId}`,
          },
          tx,
        );
      } else {
        await this.payables
          .get(order.itemType)
          .onPaid(tx, order.userId, order.itemKey, { id: orderId, number: order.number });
      }
      const invoiceNumber = order.totalPaise > 0 ? await this.invoices.issue(tx, order, now) : null;
      await this.events.publish(
        tx,
        'order.paid',
        {
          orderId,
          userId: order.userId,
          itemType: order.itemType,
          itemKey: order.itemKey,
          provider: order.provider,
          totalPaise: order.totalPaise,
          taxablePaise: order.taxablePaise,
        },
        { actorUserId: how.actorId, aggregateType: 'payment_order', aggregateId: orderId },
      );
      return { order, invoiceNumber };
    });
    if (!result) return;
    const { order, invoiceNumber } = result;
    await this.audit.record({
      actorUserId: how.actorId,
      action: 'payments.order.paid',
      entityType: 'payment_order',
      entityId: orderId,
      metadata: { number: order.number, totalPaise: order.totalPaise },
    });
    if (order.totalPaise > 0) {
      await this.notify(
        order.userId,
        'payments.paid',
        {
          amount: formatRupees(order.totalPaise),
          description: order.description,
          invoiceNumber: invoiceNumber ?? '',
        },
        `paid-${orderId}`,
      );
    }
    await this.subscriptions.notifyPlan(order.userId);
  }

  /** Super Admin: refund a paid order; what it bought ends now. */
  async refund(adminId: string, orderId: string, reason: string): Promise<AdminOrderView> {
    const order = await this.db.paymentOrder.findFirst({
      where: { id: orderId },
      include: { payments: true },
    });
    if (!order) throw this.notFound();
    if (order.status !== 'PAID')
      throw new ApiError(
        HttpStatus.CONFLICT,
        'ORDER_NOT_PAID',
        'Only a paid order can be refunded',
      );
    const provider = this.providers.get(order.provider);
    const paid = order.payments.filter((p) => p.status === 'SUCCEEDED');
    for (const p of paid) {
      await provider?.refund(
        this.providerOrder(order),
        { id: p.id, reference: p.reference, amountPaise: p.amountPaise },
        reason,
      );
    }
    await this.db.$transaction(async (tx) => {
      await tx.payment.updateMany({
        where: { orderId, status: 'SUCCEEDED' },
        data: { status: 'REFUNDED' },
      });
      await tx.paymentOrder.update({ where: { id: orderId }, data: { status: 'REFUNDED' } });
      if (order.itemType === 'PLAN') {
        await this.subscriptions.endForOrder(tx, orderId);
      } else if (order.itemType === 'CREDITS') {
        await this.credits.revoke(
          order.userId,
          'BOOST',
          packCredits(order.itemKey),
          `refund-${orderId}`,
          tx,
        );
      } else {
        await this.payables.get(order.itemType).onRefunded?.(tx, order.userId, order.itemKey);
      }
      await this.events.publish(
        tx,
        'order.refunded',
        { orderId, userId: order.userId, itemType: order.itemType, totalPaise: order.totalPaise },
        { actorUserId: adminId, aggregateType: 'payment_order', aggregateId: orderId },
      );
    });
    await this.audit.record({
      actorUserId: adminId,
      action: 'payments.order.refund',
      entityType: 'payment_order',
      entityId: orderId,
      metadata: { number: order.number, reason },
    });
    await this.notify(
      order.userId,
      'payments.refunded',
      { orderNumber: order.number, amount: formatRupees(order.totalPaise), reason },
      `refund-${orderId}`,
    );
    return this.adminOne(orderId);
  }

  /* Admin views */

  async adminList(status?: OrderStatus): Promise<AdminOrderView[]> {
    const rows = (await this.db.paymentOrder.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: status === 'AWAITING_APPROVAL' ? 'asc' : 'desc' },
      take: 200,
      include: orderInclude,
    })) as OrderRow[];
    const people = await this.directory.summaries([...new Set(rows.map((r) => r.userId))]);
    return Promise.all(
      rows.map(async (r) => ({
        ...(await this.toView(r)),
        member: people.get(r.userId) ?? this.formerMember(r.userId),
      })),
    );
  }

  async adminOne(id: string): Promise<AdminOrderView> {
    const row = (await this.db.paymentOrder.findFirst({
      where: { id },
      include: orderInclude,
    })) as OrderRow | null;
    if (!row) throw this.notFound();
    const people = await this.directory.summaries([row.userId]);
    return {
      ...(await this.toView(row)),
      member: people.get(row.userId) ?? this.formerMember(row.userId),
    };
  }

  /* Helpers */

  private amounts(tax: TaxBreakdown) {
    return {
      subtotalPaise: tax.subtotalPaise,
      discountPaise: tax.discountPaise,
      taxablePaise: tax.taxablePaise,
      gstRate: tax.gstRate,
      cgstPaise: tax.cgstPaise,
      sgstPaise: tax.sgstPaise,
      igstPaise: tax.igstPaise,
      totalPaise: tax.totalPaise,
    };
  }

  private providerOrder(o: {
    id: string;
    number: string;
    userId: string;
    description: string;
    totalPaise: number;
    providerRef: string | null;
  }): ProviderOrder {
    return {
      id: o.id,
      number: o.number,
      userId: o.userId,
      description: o.description,
      totalPaise: o.totalPaise,
      providerRef: o.providerRef,
    };
  }

  private async buyer(userId: string, billing: BillingDetails) {
    return { name: billing.name, email: await this.users.emailOf(userId) };
  }

  private async toView(row: OrderRow): Promise<OrderView> {
    const billing = billingDetailsSchema.safeParse(row.billing);
    const tax: TaxBreakdown = {
      subtotalPaise: row.subtotalPaise,
      discountPaise: row.discountPaise,
      taxablePaise: row.taxablePaise,
      gstRate: Number(row.gstRate),
      cgstPaise: row.cgstPaise,
      sgstPaise: row.sgstPaise,
      igstPaise: row.igstPaise,
      totalPaise: row.totalPaise,
      intraState: row.cgstPaise > 0 || row.sgstPaise > 0,
    };
    let next: NextAction = { type: 'none' };
    if (row.status === 'PENDING') {
      const provider = this.providers.get(row.provider);
      if (provider && billing.success)
        next = await provider.nextAction(
          this.providerOrder(row),
          await this.buyer(row.userId, billing.data),
        );
    }
    return {
      id: row.id,
      number: row.number,
      itemType: row.itemType as OrderView['itemType'],
      itemKey: row.itemKey,
      description: row.description,
      status: row.status,
      provider: row.provider,
      tax,
      couponCode: row.couponCode,
      billing: (billing.success ? billing.data : row.billing) as BillingDetails,
      payments: row.payments.map((p) => ({
        id: p.id,
        provider: p.provider,
        method: p.method,
        amountPaise: p.amountPaise,
        status: p.status,
        reference: p.reference,
        screenshotUrl: p.screenshotFileId ? `/v1/files/${p.screenshotFileId}` : null,
        note: p.note,
        rejectionReason: p.rejectionReason,
        createdAt: p.createdAt.toISOString(),
        reviewedAt: p.reviewedAt?.toISOString() ?? null,
      })),
      invoiceNumber: row.invoice?.number ?? null,
      paidAt: row.paidAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      next,
    };
  }

  private async notify(
    userId: string,
    templateKey: string,
    variables: Record<string, string>,
    dedupe: string,
  ): Promise<void> {
    const email = await this.users.emailOf(userId);
    const link = `${this.env.PUBLIC_BASE_URL.replace(/\/$/, '')}/billing`;
    for (const channel of ['IN_APP', 'EMAIL'] as const) {
      if (channel === 'EMAIL' && !email) continue;
      await this.notifications.send(
        {
          channel,
          templateKey,
          recipient: { userId, ...(channel === 'EMAIL' && email ? { email } : {}) },
          variables: { ...variables, link },
          data: { href: '/billing' },
        },
        { dedupeKey: `${dedupe}-${channel.toLowerCase()}` },
      );
    }
  }

  private formerMember(userId: string) {
    return {
      userId,
      name: 'Former member',
      designation: null,
      companyName: null,
      cityName: null,
      photoUrl: null,
    };
  }

  private notFound(): ApiError {
    return new ApiError(HttpStatus.NOT_FOUND, 'ORDER_NOT_FOUND', 'Order not found');
  }
}
