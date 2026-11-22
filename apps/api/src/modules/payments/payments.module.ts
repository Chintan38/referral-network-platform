import './payments.events.js';
import { Global, Inject, Module, type OnApplicationBootstrap } from '@nestjs/common';
import { CREDITS, PAYABLE_ITEMS, PLAN_ENTITLEMENTS } from '../../contracts/index.js';
import {
  ENV,
  ModuleRegistry,
  PersonalDataRegistry,
  PluginHost,
  PRISMA,
  type Db,
  type Env,
} from '../../core/index.js';
import { CouponsService } from './coupons.service.js';
import { CreditsService, PayableItemsRegistry } from './credits.service.js';
import { RevenueService } from './revenue.service.js';
import { InvoicesService } from './invoices.service.js';
import { OrdersService } from './orders.service.js';
import {
  AdminPaymentsController,
  BillingController,
  PaymentsController,
  PaymentWebhooksController,
  PublicPlansController,
} from './payments.controller.js';
import { PAYMENTS_MODULE_KEY, paymentsManifest } from './payments.manifest.js';
import { PlansService } from './plans.service.js';
import { FreeProvider, ManualProvider, RazorpayProvider } from './providers/builtin.providers.js';
import { PluginProviderAdapter } from './providers/plugin.providers.js';
import { PaymentProviderRegistry } from './providers/provider.js';
import { SubscriptionsService } from './subscriptions.service.js';

/**
 * Global so other modules can inject PLAN_ENTITLEMENTS (what a member's plan includes) and
 * PaymentProviderRegistry (to add payment providers).
 */
@Global()
@Module({
  controllers: [
    PublicPlansController,
    BillingController,
    PaymentsController,
    PaymentWebhooksController,
    AdminPaymentsController,
  ],
  providers: [
    PlansService,
    SubscriptionsService,
    CouponsService,
    InvoicesService,
    OrdersService,
    PaymentProviderRegistry,
    FreeProvider,
    ManualProvider,
    RazorpayProvider,
    CreditsService,
    PayableItemsRegistry,
    RevenueService,
    { provide: PLAN_ENTITLEMENTS, useExisting: SubscriptionsService },
    { provide: CREDITS, useExisting: CreditsService },
    { provide: PAYABLE_ITEMS, useExisting: PayableItemsRegistry },
  ],
  exports: [
    PLAN_ENTITLEMENTS,
    CREDITS,
    PAYABLE_ITEMS,
    PaymentProviderRegistry,
    PlansService,
    SubscriptionsService,
  ],
})
export class PaymentsModule implements OnApplicationBootstrap {
  /** Payment providers from plugins join the registry once plugins are loaded. */
  onApplicationBootstrap(): void {
    const base = this.env.PUBLIC_BASE_URL.replace(/\/$/, '');
    for (const { pluginKey, provider } of this.plugins.paymentProviders()) {
      this.providers.register(
        new PluginProviderAdapter(provider, () => this.plugins.isEnabled(pluginKey), base),
      );
    }
  }

  constructor(
    registry: ModuleRegistry,
    personalData: PersonalDataRegistry,
    private readonly providers: PaymentProviderRegistry,
    private readonly plugins: PluginHost,
    @Inject(ENV) private readonly env: Env,
    free: FreeProvider,
    manual: ManualProvider,
    razorpay: RazorpayProvider,
    orders: OrdersService,
    subscriptions: SubscriptionsService,
    @Inject(PRISMA) db: Db,
  ) {
    registry.register(paymentsManifest);
    providers.register(free);
    providers.register(manual);
    providers.register(razorpay);
    personalData.register({
      moduleKey: PAYMENTS_MODULE_KEY,
      export: async (userId) => ({
        subscription: await subscriptions.current(userId),
        orders: await orders.listFor(userId),
      }),
      // Orders and invoices are tax records and are kept as the law requires; the member's plan
      // ends and unpaid orders are cancelled.
      erase: async (userId) => {
        await db.$transaction([
          db.subscription.updateMany({
            where: { userId, status: { in: ['TRIALING', 'ACTIVE'] } },
            data: { status: 'CANCELLED', note: 'Account erased' },
          }),
          db.paymentOrder.updateMany({
            where: { userId, status: { in: ['PENDING', 'AWAITING_APPROVAL'] } },
            data: { status: 'CANCELLED' },
          }),
        ]);
      },
    });
  }
}
