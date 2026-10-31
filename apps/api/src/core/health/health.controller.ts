import { Controller, Get, HttpStatus, Inject, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Redis } from 'ioredis';
import { Public } from '../authz/decorators.js';
import { CORE_MODULE_KEY } from '../core.manifest.js';
import type { Db } from '../database/prisma.js';
import { ModuleScope } from '../modules/module-scope.decorator.js';
import { PRISMA, REDIS } from '../tokens.js';

@ApiTags('health')
@ModuleScope(CORE_MODULE_KEY)
@Public()
@Controller('health')
export class HealthController {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Get()
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  async ready() {
    const checks = { database: false, redis: false };
    try {
      await this.db.$queryRaw`SELECT 1`;
      checks.database = true;
    } catch {
      checks.database = false;
    }
    try {
      checks.redis = (await this.redis.ping()) === 'PONG';
    } catch {
      checks.redis = false;
    }
    if (!checks.database || !checks.redis) {
      throw new ServiceUnavailableException({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: 'NOT_READY',
        message: 'Dependencies are not ready',
        details: checks,
      });
    }
    return { status: 'ready', checks };
  }
}
