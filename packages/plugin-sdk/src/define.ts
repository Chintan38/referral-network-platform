import type { ModuleManifest } from './manifest.js';
import type { PluginDefinition } from './plugin.js';
import { ManifestValidationError, validateManifest } from './validate.js';

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as object)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

/** Validates and freezes a module manifest. Throws ManifestValidationError when invalid. */
export function defineModule(manifest: ModuleManifest): Readonly<ModuleManifest> {
  const problems = validateManifest(manifest);
  if (problems.length > 0) throw new ManifestValidationError(manifest.key, problems);
  return deepFreeze(manifest);
}

/** Validates a plugin definition. Plugins must use kind `plugin` and declare a pluginType. */
export function definePlugin(definition: PluginDefinition): PluginDefinition {
  if (definition.manifest.kind !== 'plugin') {
    throw new ManifestValidationError(definition.manifest.key, ['kind must be "plugin"']);
  }
  defineModule(definition.manifest);
  return definition;
}
