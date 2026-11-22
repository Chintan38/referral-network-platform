import { Injectable } from '@nestjs/common';
import type { NextAction } from '@rnp/shared';

/** What a provider needs to know about an order. */
export interface ProviderOrder {
  id: string;
  number: string;
  userId: string;
  description: string;
  totalPaise: number;
  providerRef: string | null;
}

export interface ProviderPayment {
  id: string;
  reference: string | null;
  amountPaise: number;
}

/**
 * A way to pay. Built in: free, manual and Razorpay; more can be registered later (for example
 * by plugins) through PaymentProviderRegistry.register.
 */
export interface PaymentProvider {
  readonly key: string;
  readonly label: string;
  readonly description: string;
  /** Switched on by the Super Admin and fully set up (keys present). */
  available(): Promise<boolean>;
  /** Whether it can take this amount (free only takes ₹0, the others only more). */
  accepts(totalPaise: number): boolean;
  /**
   * Called once the order exists. Returns what the member does next, and an optional
   * provider reference stored on the order (for example the Razorpay order id).
   */
  createOrder(
    order: ProviderOrder,
    buyer: { name: string; email: string | null },
  ): Promise<{ next: NextAction; providerRef?: string }>;
  /** What the member does next for an existing unpaid order. */
  nextAction(
    order: ProviderOrder,
    buyer: { name: string; email: string | null },
  ): Promise<NextAction>;
  /** Gives money back for a successful payment; manual providers just record it. */
  refund(order: ProviderOrder, payment: ProviderPayment, reason: string): Promise<void>;
}

/** Providers by key. Modules and plugins add theirs at start-up. */
@Injectable()
export class PaymentProviderRegistry {
  private readonly providers = new Map<string, PaymentProvider>();

  register(provider: PaymentProvider): void {
    if (this.providers.has(provider.key)) {
      throw new Error(`Payment provider "${provider.key}" is already registered`);
    }
    this.providers.set(provider.key, provider);
  }

  get(key: string): PaymentProvider | undefined {
    return this.providers.get(key);
  }

  all(): PaymentProvider[] {
    return [...this.providers.values()];
  }

  /** Providers a member can choose for this amount. */
  async availableFor(totalPaise: number): Promise<PaymentProvider[]> {
    const result: PaymentProvider[] = [];
    for (const p of this.providers.values()) {
      if (p.accepts(totalPaise) && (await p.available())) result.push(p);
    }
    return result;
  }
}
