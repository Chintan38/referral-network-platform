import { SetMetadata } from '@nestjs/common';

export const MODULE_SCOPE_KEY = 'rnp:module-scope';

/**
 * Marks a controller (or event-handler provider) as belonging to a module.
 * Routes of disabled modules respond 404; handlers of disabled modules are skipped.
 */
export const ModuleScope = (moduleKey: string) => SetMetadata(MODULE_SCOPE_KEY, moduleKey);
