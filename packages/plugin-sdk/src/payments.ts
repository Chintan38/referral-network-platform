/**
 * Payment providers added by plugins.
 *
 * A payment-provider plugin returns `paymentProviders` from register(). The payments module
 * offers each provider at checkout while the plugin is enabled and the provider reports itself
 * available. Amounts are in paise and include GST (the order total).
 */

export interface PluginPaymentOrder {
  id: string;
  /** Order number shown to the member, for example ORD-2026-000123. */
  number: string;
  userId: string;
  description: string;
  totalPaise: number;
  /** What createOrder returned as providerRef, once set. */
  providerRef: string | null;
  /** Where to send the member back after paying (the order page). */
  returnUrl: string;
  /** Where the provider should send payment notifications (the callback endpoint). */
  callbackUrl: string;
}

export interface PluginBuyer {
  name: string;
  email: string | null;
}

/** What the member does next: nothing (paid at once) or open the provider's payment page. */
export type PluginNextAction = { type: 'none' } | { type: 'redirect'; url: string };

/** Result of a payment notification sent to the callback endpoint. */
export type PluginCallbackResult =
  | {
      status: 'paid';
      /** The providerRef of the order this payment belongs to. */
      providerRef: string;
      /** The provider's payment id (shown on the order and used for refunds). */
      reference: string;
      /** Amount actually paid; the order is confirmed only when it equals the order total. */
      amountPaise: number;
    }
  | { status: 'ignored' };

export interface PluginPaymentProvider {
  /** Unique key, stored on orders; use the plugin key or start with it. */
  readonly key: string;
  readonly label: string;
  readonly description: string;
  /** Smallest order total the provider takes, paise (default 100). */
  readonly minAmountPaise?: number;
  /** Set up and allowed to take payments (keys present, switched on in the plugin settings). */
  isAvailable(): Promise<boolean>;
  createOrder(
    order: PluginPaymentOrder,
    buyer: PluginBuyer,
  ): Promise<{ next: PluginNextAction; providerRef?: string }>;
  /** What the member does next for an order that is still unpaid. */
  nextAction?(order: PluginPaymentOrder, buyer: PluginBuyer): Promise<PluginNextAction>;
  /**
   * Checks and reads a notification the provider sent to the callback URL (verify its
   * signature here). Return "ignored" for anything that is not a successful payment.
   */
  handleCallback(input: {
    headers: Record<string, string | undefined>;
    rawBody: Buffer | undefined;
    query: Record<string, string>;
  }): Promise<PluginCallbackResult>;
  /** Gives money back; without it refunds are recorded only. */
  refund?(
    order: PluginPaymentOrder,
    payment: { reference: string | null; amountPaise: number },
    reason: string,
  ): Promise<void>;
}
