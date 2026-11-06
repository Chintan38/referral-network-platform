import { DynamicModule, Module, Type } from '@nestjs/common';
import { CoreModule } from './core/core.module.js';
import type { Runtime } from './core/tokens.js';
import { FEATURE_MODULES } from './modules/index.js';
import { PluginsModule } from './plugins/plugins.module.js';

@Module({})
export class AppModule {
  /**
   * @param runtime whether this process serves HTTP and/or runs background workers
   * @param extra additional modules (used by tests to load fixture modules)
   */
  static forRoot(
    runtime: Runtime,
    extra: Array<Type<unknown> | DynamicModule> = [],
  ): DynamicModule {
    return {
      module: AppModule,
      imports: [CoreModule.forRoot(runtime), ...FEATURE_MODULES, PluginsModule, ...extra],
    };
  }
}
