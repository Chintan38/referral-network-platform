import { CanActivate, ExecutionContext, Injectable, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { MODULE_SCOPE_KEY } from './module-scope.decorator.js';
import { ModuleRegistry } from './module-registry.service.js';

/** Hides every route of a disabled module (responds 404 as if the route did not exist). */
@Injectable()
export class ModuleEnabledGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly registry: ModuleRegistry,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const moduleKey = this.reflector.getAllAndOverride<string | undefined>(MODULE_SCOPE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!moduleKey) return true;
    if (await this.registry.isEnabled(moduleKey)) return true;
    throw new NotFoundException();
  }
}
