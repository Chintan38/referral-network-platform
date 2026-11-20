import './cards.events.js';
import { Module } from '@nestjs/common';
import { ModerationRegistry, ModuleRegistry, PersonalDataRegistry } from '../../core/index.js';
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
export class CardsModule {
  constructor(
    registry: ModuleRegistry,
    personalData: PersonalDataRegistry,
    moderation: ModerationRegistry,
    cards: CardsService,
    interactions: CardInteractionsService,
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
