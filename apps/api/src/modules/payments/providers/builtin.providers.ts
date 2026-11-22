import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { MANUAL_METHODS, upiPayUrl, type NextAction } from '@rnp/shared';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { ApiError, SettingsService } from '../../../core/index.js';
import { paymentsSettings as S } from '../payments.manifest.js';
import type { PaymentProvider, ProviderOrder, ProviderPayment } from './provider.js';

/** ₹0 orders: free plans, 100 % coupons. Completes at once. */
@Injectable()
export class FreeProvider implements PaymentProvider {
  readonly key = 'free';
  readonly label = 'Free';
  readonly description = 'Nothing to pay';

  async available(): Promise<boolean> {
    return true;
  }

  accepts(totalPaise: number): boolean {
    return totalPaise === 0;
  }

  async createOrder(): Promise<{ next: NextAction }> {
    return { next: { type: 'none' } };
  }

  async nextAction(): Promise<NextAction> {
    return { type: 'none' };
  }

  async refund(): Promise<void> {
    // Nothing was paid.
  }
}

/**
 * Bank transfer, UPI, cash or cheque. The member sends a reference (and a screenshot); an
 * admin approves or rejects it.
 */
@Injectable()
export class ManualProvider implements PaymentProvider {
  readonly key = 'manual';
  readonly label = 'Bank transfer, UPI, cash or cheque';
  readonly description =
    'Pay directly and enter the reference; we confirm it, usually within a working day.';

  constructor(private readonly settings: SettingsService) {}

  async available(): Promise<boolean> {
    return this.settings.getBoolean(S.manualEnabled);
  }

  accepts(totalPaise: number): boolean {
    return totalPaise > 0;
  }

  async createOrder(order: ProviderOrder): Promise<{ next: NextAction }> {
    return { next: await this.nextAction(order) };
  }

  async nextAction(order: ProviderOrder): Promise<NextAction> {
    const [instructions, upiId, upiName] = await Promise.all([
      this.settings.getString(S.manualInstructions),
      this.settings.getString(S.manualUpiId),
      this.settings.getString(S.manualUpiName),
    ]);
    const upi = upiId
      ? {
          id: upiId,
          name: upiName,
          url: `${upiPayUrl(upiId, upiName || undefined)}&am=${(order.totalPaise / 100).toFixed(2)}&tn=${encodeURIComponent(order.number)}`,
        }
      : null;
    return { type: 'manual', instructions, upi, methods: [...MANUAL_METHODS] };
  }

  async refund(): Promise<void> {
    // The money goes back outside the platform; the refund is only recorded.
  }
}

interface RazorpayOrder {
  id: string;
  amount: number;
  currency: string;
  receipt: string;
}

/**
 * Razorpay (cards, UPI, net banking). Shown only when switched on and both keys are set.
 * Payments are confirmed by the checkout signature and, independently, by the webhook.
 */
@Injectable()
export class RazorpayProvider implements PaymentProvider {
  readonly key = 'razorpay';
  readonly label = 'Card, UPI or net banking (Razorpay)';
  readonly description = 'Pay online; your plan starts at once.';
  private readonly logger = new Logger(RazorpayProvider.name);
  /** Overridable in tests. */
  apiBase = 'https://api.razorpay.com/v1';
  fetchImpl: typeof fetch = (...args) => fetch(...args);

  constructor(private readonly settings: SettingsService) {}

  private async keys(): Promise<{ keyId: string; keySecret: string } | null> {
    const [keyId, keySecret] = await Promise.all([
      this.settings.getString(S.razorpayKeyId),
      this.settings.getString(S.razorpayKeySecret),
    ]);
    return keyId && keySecret ? { keyId, keySecret } : null;
  }

  async available(): Promise<boolean> {
    return (await this.settings.getBoolean(S.razorpayEnabled)) && (await this.keys()) !== null;
  }

  accepts(totalPaise: number): boolean {
    // Razorpay's minimum is ₹1.
    return totalPaise >= 100;
  }

  private async call<T>(path: string, body: unknown): Promise<T> {
    const keys = await this.keys();
    if (!keys)
      throw new ApiError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'PROVIDER_UNAVAILABLE',
        'Online payment is not set up',
      );
    const res = await this.fetchImpl(`${this.apiBase}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Basic ${Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString('base64')}`,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      this.logger.warn(
        `Razorpay ${path} failed: ${res.status} ${await res.text().catch(() => '')}`,
      );
      throw new ApiError(
        HttpStatus.BAD_GATEWAY,
        'PROVIDER_ERROR',
        'Online payment is not reachable right now. Try again or pay by bank transfer.',
      );
    }
    return (await res.json()) as T;
  }

  async createOrder(
    order: ProviderOrder,
    buyer: { name: string; email: string | null },
  ): Promise<{ next: NextAction; providerRef: string }> {
    const remote = await this.call<RazorpayOrder>('/orders', {
      amount: order.totalPaise,
      currency: 'INR',
      receipt: order.number,
      notes: { orderId: order.id },
    });
    return { next: await this.next(order, buyer, remote.id), providerRef: remote.id };
  }

  async nextAction(
    order: ProviderOrder,
    buyer: { name: string; email: string | null },
  ): Promise<NextAction> {
    if (!order.providerRef) return { type: 'none' };
    return this.next(order, buyer, order.providerRef);
  }

  private async next(
    order: ProviderOrder,
    buyer: { name: string; email: string | null },
    remoteId: string,
  ): Promise<NextAction> {
    const keys = await this.keys();
    return {
      type: 'razorpay',
      keyId: keys?.keyId ?? '',
      orderId: remoteId,
      amountPaise: order.totalPaise,
      name: buyer.name,
      email: buyer.email,
    };
  }

  /** Checkout signature: HMAC-SHA256 of "<razorpay order id>|<payment id>" with the key secret. */
  async verifyCheckout(
    remoteOrderId: string,
    paymentId: string,
    signature: string,
  ): Promise<boolean> {
    const keys = await this.keys();
    if (!keys) return false;
    return safeEqual(
      createHmac('sha256', keys.keySecret).update(`${remoteOrderId}|${paymentId}`).digest('hex'),
      signature,
    );
  }

  /** Webhook signature: HMAC-SHA256 of the raw body with the webhook secret. */
  async verifyWebhook(rawBody: Buffer, signature: string): Promise<boolean> {
    const secret = await this.settings.getString(S.razorpayWebhookSecret);
    if (!secret) return false;
    return safeEqual(createHmac('sha256', secret).update(rawBody).digest('hex'), signature);
  }

  async refund(_order: ProviderOrder, payment: ProviderPayment, reason: string): Promise<void> {
    if (!payment.reference) return;
    await this.call(`/payments/${encodeURIComponent(payment.reference)}/refund`, {
      amount: payment.amountPaise,
      notes: { reason: reason.slice(0, 200) },
    });
  }
}

function safeEqual(expected: string, given: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(given ?? '');
  return a.length === b.length && timingSafeEqual(a, b);
}
