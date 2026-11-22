import type { NextAction } from '@rnp/shared';
import type {
  PluginCallbackResult,
  PluginPaymentOrder,
  PluginPaymentProvider,
} from '@rnp/plugin-sdk';
import type { PaymentProvider, ProviderOrder, ProviderPayment } from './provider.js';

/**
 * A payment provider from a plugin, offered only while the plugin is enabled. Plugins cannot
 * add HTTP routes yet, so payment notifications reach them through the payments module's
 * callback endpoint (/v1/public/payments/providers/:key/callback).
 */
export class PluginProviderAdapter implements PaymentProvider {
  readonly key: string;
  readonly label: string;
  readonly description: string;

  constructor(
    private readonly plugin: PluginPaymentProvider,
    private readonly pluginEnabled: () => Promise<boolean>,
    private readonly baseUrl: string,
  ) {
    this.key = plugin.key;
    this.label = plugin.label;
    this.description = plugin.description;
  }

  async available(): Promise<boolean> {
    return (await this.pluginEnabled()) && (await this.plugin.isAvailable());
  }

  accepts(totalPaise: number): boolean {
    return totalPaise >= (this.plugin.minAmountPaise ?? 100);
  }

  private order(o: ProviderOrder): PluginPaymentOrder {
    return {
      ...o,
      returnUrl: `${this.baseUrl}/billing/orders/${o.id}`,
      callbackUrl: `${this.baseUrl}/v1/public/payments/providers/${encodeURIComponent(this.key)}/callback`,
    };
  }

  async createOrder(order: ProviderOrder, buyer: { name: string; email: string | null }) {
    const started = await this.plugin.createOrder(this.order(order), buyer);
    return {
      next: started.next as NextAction,
      ...(started.providerRef ? { providerRef: started.providerRef } : {}),
    };
  }

  async nextAction(
    order: ProviderOrder,
    buyer: { name: string; email: string | null },
  ): Promise<NextAction> {
    return ((await this.plugin.nextAction?.(this.order(order), buyer)) ?? {
      type: 'none',
    }) as NextAction;
  }

  handleCallback(
    input: Parameters<PluginPaymentProvider['handleCallback']>[0],
  ): Promise<PluginCallbackResult> {
    return this.plugin.handleCallback(input);
  }

  async refund(order: ProviderOrder, payment: ProviderPayment, reason: string): Promise<void> {
    await this.plugin.refund?.(
      this.order(order),
      { reference: payment.reference, amountPaise: payment.amountPaise },
      reason,
    );
  }
}
