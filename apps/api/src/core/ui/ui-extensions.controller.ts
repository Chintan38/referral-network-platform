import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { EXTENSION_SLOTS, type ExtensionSlot, type UiExtension } from '@rnp/plugin-sdk';
import { AuthorizationService } from '../authz/authorization.service.js';
import { CurrentUser, type AuthUser } from '../authz/decorators.js';
import { CORE_MODULE_KEY } from '../core.manifest.js';
import { ModuleScope } from '../modules/module-scope.decorator.js';
import { ModuleRegistry } from '../modules/module-registry.service.js';

export type UiExtensionView = UiExtension & { moduleKey: string };

/**
 * UI extension slots: menu, dashboard widgets, profile tabs, card sections, admin pages and
 * settings pages contributed by enabled modules, filtered by the user's permissions.
 */
@ApiTags('ui')
@ApiBearerAuth()
@ModuleScope(CORE_MODULE_KEY)
@Controller('ui')
export class UiExtensionsController {
  constructor(
    private readonly registry: ModuleRegistry,
    private readonly authz: AuthorizationService,
  ) {}

  @Get('extensions')
  async extensions(@CurrentUser() user: AuthUser) {
    const enabled = await this.registry.enabledKeys();
    const slots = Object.fromEntries(
      EXTENSION_SLOTS.map((slot) => [slot, [] as UiExtensionView[]]),
    ) as Record<ExtensionSlot, UiExtensionView[]>;
    for (const manifest of this.registry.list()) {
      if (!enabled.has(manifest.key)) continue;
      for (const extension of manifest.ui) {
        if (extension.permission && !this.authz.contextCan(user.context, extension.permission))
          continue;
        slots[extension.slot].push({ ...extension, moduleKey: manifest.key });
      }
    }
    for (const slot of EXTENSION_SLOTS) {
      slots[slot].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.label.localeCompare(b.label));
    }
    return { slots };
  }
}
