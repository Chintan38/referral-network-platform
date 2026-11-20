import './testimonials.events.js';
import { Global, Module } from '@nestjs/common';
import { TESTIMONIALS_READER } from '../../contracts/index.js';
import { ModerationRegistry, ModuleRegistry, PersonalDataRegistry } from '../../core/index.js';
import {
  AdminTestimonialsController,
  PublicTestimonialsController,
  TestimonialsController,
} from './testimonials.controller.js';
import { TESTIMONIALS_MODULE_KEY, testimonialsManifest } from './testimonials.manifest.js';
import { TestimonialsService } from './testimonials.service.js';

/** Global so the profiles module can inject the TESTIMONIALS_READER contract. */
@Global()
@Module({
  controllers: [TestimonialsController, PublicTestimonialsController, AdminTestimonialsController],
  providers: [
    TestimonialsService,
    { provide: TESTIMONIALS_READER, useExisting: TestimonialsService },
  ],
  exports: [TESTIMONIALS_READER],
})
export class TestimonialsModule {
  constructor(
    registry: ModuleRegistry,
    personalData: PersonalDataRegistry,
    moderation: ModerationRegistry,
    testimonials: TestimonialsService,
  ) {
    registry.register(testimonialsManifest);
    personalData.register({
      moduleKey: TESTIMONIALS_MODULE_KEY,
      export: (userId) => testimonials.exportFor(userId),
      erase: (userId) => testimonials.eraseFor(userId),
    });
    moderation.register({
      type: 'TESTIMONIAL',
      moduleKey: TESTIMONIALS_MODULE_KEY,
      label: 'Testimonial',
      describe: (id) => testimonials.moderationItem(id),
      takeDown: (id) => testimonials.hide(id),
      recent: (limit) => testimonials.recentApprovedIds(limit),
    });
  }
}
