/**
 * Public interface of the core for modules. Modules import from this file only; the
 * architecture test fails if a module reaches into core internals or another module.
 */
export { AuditService, type AuditEntry } from './audit/audit.service.js';
export { AccessTokenService } from './authz/access-token.service.js';
export { AuthorizationService, type AuthzContext } from './authz/authorization.service.js';
export {
  CurrentUser,
  Public,
  RequirePermission,
  type AuthenticatedRequest,
  type AuthUser,
} from './authz/decorators.js';
export { CryptoService } from './crypto/crypto.service.js';
export { DB_NULL } from './database/json.js';
export type { Db, DbOrTx, Tx } from './database/prisma.js';
export { EventBus } from './events/event-bus.service.js';
export { HandlesEvent } from './events/handles-event.decorator.js';
export { ApiError } from './http/api-error.js';
export { pageArgs, PageQueryDto, type Paginated } from './http/pagination.js';
export { ReqMeta, readRequestMeta, type RequestMeta } from './http/request-meta.js';
export {
  ModerationRegistry,
  type ModerationItem,
  type ModerationTarget,
} from './moderation/moderation.registry.js';
export { ModuleRegistry } from './modules/module-registry.service.js';
export { ModuleScope } from './modules/module-scope.decorator.js';
export { NotificationChannelRegistry } from './notifications/notification-channel.registry.js';
export {
  NotificationsService,
  type SendNotificationInput,
} from './notifications/notifications.service.js';
export { PluginHost } from './plugins/plugin-host.service.js';
export { QUEUES, QueueService, type QueueName } from './queue/queue.service.js';
export { RateLimiter } from './rate-limit/rate-limiter.service.js';
export { SettingsService } from './settings/settings.service.js';
export {
  ENV,
  GLOBAL_SCOPE_ID,
  GLOBAL_SCOPE_TYPE,
  PRISMA,
  REDIS,
  RUNTIME,
  type Runtime,
} from './tokens.js';
export { FilesService, type UploadedImageFile } from './storage/files.service.js';
export { ImageUpload } from './storage/image-upload.js';
export { PersonalDataRegistry, type PersonalDataHandler } from './users/personal-data.registry.js';
export { normalizeEmail, UsersService, type PersonProfile } from './users/users.service.js';
export { RolesService } from './users/roles.service.js';
export type { Env } from '../config/env.js';
