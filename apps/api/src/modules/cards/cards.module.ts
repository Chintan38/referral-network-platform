import './cards.events.js';
import { Module, type OnApplicationBootstrap } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { PAYABLE_ITEMS, type PayableItems } from '../../contracts/index.js';
import {
  ModerationRegistry,
  ModuleRegistry,
  PersonalDataRegistry,
  type DbOrTx,
} from '../../core/index.js';
import { AdminThemesService } from './admin-themes.service.js';
import {
  AdminCardOrdersController,
  AdminCardThemesController,
  CardDesignController,
  CardOrdersController,
  PublicNfcController,
} from './card-design.controller.js';
import { CardDesignService } from './card-design.service.js';
import { CardInteractionsService } from './card-interactions.service.js';
import { CardOrdersService } from './card-orders.service.js';
import { CardPlanService } from './card-plan.service.js';
import { CardReportsService } from './card-reports.service.js';
import {
  CardsController,
  PublicCardsController,
  PublicCardThemesController,
} from './cards.controller.js';
import { CARDS_MODULE_KEY, cardsManifest } from './cards.manifest.js';
import { CardsService } from './cards.service.js';
import { ThemesService } from './themes.service.js';

@Module({
  controllers: [
    PublicCardThemesController,
    PublicCardsController,
    CardsController,
    CardDesignController,
    CardOrdersController,
    PublicNfcController,
    AdminCardThemesController,
    AdminCardOrdersController,
  ],
  providers: [
    ThemesService,
    CardsService,
    CardInteractionsService,
    CardPlanService,
    CardDesignService,
    AdminThemesService,
    CardOrdersService,
    CardReportsService,
  ],
  exports: [ThemesService],
})
export class CardsModule implements OnApplicationBootstrap {
  /** Card orders are paid through checkout when the payments module is present. */
  onApplicationBootstrap(): void {
    let payables: PayableItems;
    try {
      payables = this.moduleRef.get<PayableItems>(PAYABLE_ITEMS, { strict: false });
    } catch {
      return;
    }
    payables.register({
      type: 'CARD_ORDER',
      describe: (userId, key) => this.orders.payable(userId, key),
      onPaid: (tx, userId, key, order) =>
        this.orders.paidThroughCheckout(tx as DbOrTx, userId, key, order),
      onRefunded: (tx, userId, key) =>
        this.orders.refundedThroughCheckout(tx as DbOrTx, userId, key),
    });
  }

  constructor(
    registry: ModuleRegistry,
    personalData: PersonalDataRegistry,
    moderation: ModerationRegistry,
    cards: CardsService,
    interactions: CardInteractionsService,
    private readonly orders: CardOrdersService,
    private readonly moduleRef: ModuleRef,
  ) {
    registry.register(cardsManifest);
    personalData.register({
      moduleKey: CARDS_MODULE_KEY,
      export: async (userId) => {
        const card = await cards.exportFor(userId);
        return card
          ? {
              card,
              leads: await interactions.leads(userId),
              appointments: await interactions.appointments(userId),
            }
          : null;
      },
      erase: (userId) => cards.eraseFor(userId),
    });
    // Members can report a card; taking it down unpublishes it.
    moderation.register({
      type: 'CARD',
      moduleKey: CARDS_MODULE_KEY,
      label: 'Digital card',
      describe: (id) => cards.moderationItem(id),
      takeDown: (id) => cards.unpublish(id),
    });
  }
}
