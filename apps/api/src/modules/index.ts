import type { DynamicModule, Type } from '@nestjs/common';
import { AuthModule } from './auth/auth.module.js';

/**
 * Built-in feature modules, in load order. Each module registers its manifest with the core
 * module registry; Super Admins can disable non-required modules at runtime.
 */
export const FEATURE_MODULES: Array<Type<unknown> | DynamicModule> = [AuthModule];
