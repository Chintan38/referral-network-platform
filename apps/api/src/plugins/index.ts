import helloWorld from '@rnp/plugin-hello-world';
import type { PluginDefinition } from '@rnp/plugin-sdk';

/**
 * Plugins that ship with this build, in load order. Each one is registered like a built-in
 * module (kind "plugin"), so a Super Admin can enable or disable it in Admin > Modules.
 */
export const INSTALLED_PLUGINS: PluginDefinition[] = [helloWorld];
