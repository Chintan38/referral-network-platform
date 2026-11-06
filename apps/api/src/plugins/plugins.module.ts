import { Module } from '@nestjs/common';
import { PluginHost } from '../core/index.js';
import { INSTALLED_PLUGINS } from './index.js';

/** Hands the bundled plugins to the core plugin host. */
@Module({})
export class PluginsModule {
  constructor(host: PluginHost) {
    for (const plugin of INSTALLED_PLUGINS) host.install(plugin);
  }
}
