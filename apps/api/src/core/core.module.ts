import { DynamicModule, Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, DiscoveryModule } from '@nestjs/core';
import { parseEnv, type Env } from '../config/env.js';
import { AuditController } from './audit/audit.controller.js';
import { AuditService } from './audit/audit.service.js';
import { AccessTokenService } from './authz/access-token.service.js';
import { AuthorizationService } from './authz/authorization.service.js';
import { JwtAuthGuard } from './authz/jwt-auth.guard.js';
import { PermissionsGuard } from './authz/permissions.guard.js';
import { coreManifest } from './core.manifest.js';
import { CoreShutdown } from './core-shutdown.service.js';
import { CryptoService } from './crypto/crypto.service.js';
import { createPrismaClient } from './database/prisma.js';
import { EventBus } from './events/event-bus.service.js';
import { EventHandlerRegistry } from './events/event-handler.registry.js';
import { EventsAdminController } from './events/events-admin.controller.js';
import { OutboxRelay } from './events/outbox-relay.service.js';
import { HealthController } from './health/health.controller.js';
import { AllExceptionsFilter } from './http/all-exceptions.filter.js';
import { ModuleEnabledGuard } from './modules/module-enabled.guard.js';
import { ModerationRegistry } from './moderation/moderation.registry.js';
import { ModuleRegistry } from './modules/module-registry.service.js';
import { ModuleSyncService } from './modules/module-sync.service.js';
import { ModulesController } from './modules/modules.controller.js';
import { EmailChannel, InAppChannel } from './notifications/channels.js';
import { EmailTransportFactory } from './notifications/email/email-transport.factory.js';
import { MessageTemplatesService } from './notifications/message-templates.service.js';
import { NotificationChannelRegistry } from './notifications/notification-channel.registry.js';
import { NotificationsController } from './notifications/notifications.controller.js';
import { NotificationsService } from './notifications/notifications.service.js';
import { TemplatesAdminController } from './notifications/templates-admin.controller.js';
import { PluginHost } from './plugins/plugin-host.service.js';
import { PlatformBootstrap } from './platform-bootstrap.service.js';
import { QueueService } from './queue/queue.service.js';
import { RateLimiter } from './rate-limit/rate-limiter.service.js';
import { createRedisClient } from './redis/redis.js';
import { FileStorage, S3FileStorage } from './storage/file-storage.js';
import { FilesController } from './storage/files.controller.js';
import { FilesService } from './storage/files.service.js';
import { SettingsController } from './settings/settings.controller.js';
import { SettingsService } from './settings/settings.service.js';
import { ENV, PRISMA, REDIS, RUNTIME, type Runtime } from './tokens.js';
import { UiExtensionsController } from './ui/ui-extensions.controller.js';
import { AdminRolesController } from './users/admin-roles.controller.js';
import { AdminUsersController } from './users/admin-users.controller.js';
import { MeController } from './users/me.controller.js';
import { RolesService } from './users/roles.service.js';
import { UserLifecycleHandlers } from './users/user-lifecycle.handlers.js';
import { PersonalDataRegistry } from './users/personal-data.registry.js';
import { UsersService } from './users/users.service.js';

const exported = [
  ENV,
  RUNTIME,
  PRISMA,
  REDIS,
  CryptoService,
  AuditService,
  EventBus,
  EventHandlerRegistry,
  PluginHost,
  QueueService,
  ModuleRegistry,
  SettingsService,
  AccessTokenService,
  AuthorizationService,
  RateLimiter,
  UsersService,
  PersonalDataRegistry,
  RolesService,
  NotificationChannelRegistry,
  NotificationsService,
  MessageTemplatesService,
  FilesService,
  ModerationRegistry,
];

/**
 * The platform core. Global, so modules can inject its public services (UsersService,
 * SettingsService, EventBus, NotificationsService, ...) without importing internals.
 */
@Global()
@Module({})
export class CoreModule {
  constructor(registry: ModuleRegistry) {
    registry.register(coreManifest);
  }

  static forRoot(runtime: Runtime): DynamicModule {
    return {
      module: CoreModule,
      imports: [DiscoveryModule],
      controllers: [
        HealthController,
        SettingsController,
        MeController,
        UiExtensionsController,
        NotificationsController,
        AdminUsersController,
        AdminRolesController,
        ModulesController,
        AuditController,
        EventsAdminController,
        TemplatesAdminController,
        FilesController,
      ],
      providers: [
        { provide: ENV, useFactory: (): Env => parseEnv() },
        { provide: RUNTIME, useValue: runtime },
        {
          provide: PRISMA,
          useFactory: (env: Env) => createPrismaClient(env.DATABASE_URL),
          inject: [ENV],
        },
        {
          provide: REDIS,
          useFactory: (env: Env) => createRedisClient(env.REDIS_URL),
          inject: [ENV],
        },
        CryptoService,
        AuditService,
        EventBus,
        EventHandlerRegistry,
        OutboxRelay,
        {
          provide: FileStorage,
          useFactory: (env: Env) => new S3FileStorage(env),
          inject: [ENV],
        },
        FilesService,
        QueueService,
        ModuleRegistry,
        ModuleSyncService,
        SettingsService,
        AccessTokenService,
        AuthorizationService,
        RateLimiter,
        UsersService,
        PersonalDataRegistry,
        ModerationRegistry,
        RolesService,
        NotificationChannelRegistry,
        InAppChannel,
        EmailChannel,
        EmailTransportFactory,
        MessageTemplatesService,
        NotificationsService,
        UserLifecycleHandlers,
        PluginHost,
        PlatformBootstrap,
        CoreShutdown,
        // Guard order matters: hide disabled modules, authenticate, then check permissions.
        { provide: APP_GUARD, useClass: ModuleEnabledGuard },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: PermissionsGuard },
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
      ],
      exports: exported,
    };
  }
}
