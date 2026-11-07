# Architecture

## Processes

| Process | Entry                    | Role                                                                   |
| ------- | ------------------------ | ---------------------------------------------------------------------- |
| API     | `apps/api/src/main.ts`   | REST API under `/v1`, OpenAPI at `/v1/docs`                            |
| Worker  | `apps/api/src/worker.ts` | Outbox relay, event consumers, notification delivery, maintenance jobs |
| Web     | `apps/web`               | Next.js App Router; talks to the API through `/v1` on the same origin  |

Both API and worker load the same Nest modules. `Runtime` (`{ http, workers }`) decides whether
queue workers and the outbox relay start.

## Core and modules

The core (`apps/api/src/core`) provides only: users and roles, permissions, settings, event bus,
module registry, notification channel registry, audit log, UI extension slots. The payment provider
registry and the theme registry are added to the core in the phases that first use them (7 and 6).

Every feature is a module in `apps/api/src/modules/<key>` with a manifest (`<key>.manifest.ts`)
built with `defineModule()` from `@rnp/plugin-sdk`. The manifest lists version, dependencies,
permissions, API routes, UI extensions, settings schema, migration folders, owned tables, events
emitted and handled, and message templates.

Rules, enforced by tests:

- A module imports only its own files, `src/core/index.ts` and `src/contracts`
  (`test/unit/architecture.spec.ts`).
- The core never imports modules; `src/contracts` imports neither.
- Every controller belongs to a module (`@ModuleScope`), and the manifest lists exactly the routes
  the controllers serve, with the same permission or public flag (`test/e2e/contract.e2e-spec.ts`).
- Every table has `id` (UUID), `created_at`, `updated_at`, `deleted_at`, and is owned by exactly one
  manifest.

When a module needs data owned by another module it injects a contract token from
`apps/api/src/contracts` instead of importing code or reading tables:

| Token                 | Provided by    | Used for                                                           |
| --------------------- | -------------- | ------------------------------------------------------------------ |
| `MASTER_DATA`         | `masterdata`   | Lookups, fuzzy company search, merged-company families, badges     |
| `PROFILE_DIRECTORY`   | `profiles`     | Names, designations, companies and cities of members               |
| `NETWORK_RELATIONS`   | `network`      | Introductions between members, referral totals, introduction facts |
| `POINTS_READER`       | `points`       | Points, monthly points, level and achievements of members          |
| `TESTIMONIALS_READER` | `testimonials` | Average rating and count of approved testimonials                  |

DPDP data rights go through the core `PersonalDataRegistry`: each module registers an `export` and
an `erase` function for its own tables. `GET /v1/me/data-export` collects every module's export;
`POST /v1/me/erase` erases module data first, then anonymises and closes the account. Audit log
entries are kept.

At startup `ModuleSyncService` writes manifests to the database (under an advisory lock): system
roles, module rows, permissions, default settings rows and message templates. Permissions are
granted to their `defaultRoles` only when first created; later changes by a Super Admin are kept.
`SUPER_ADMIN` always holds every permission.

Disabling a module (`PATCH /v1/admin/modules/:key`) hides its routes (404), menu items, widgets and
event handlers. Its data stays. Required modules (`core`, `auth`) cannot be disabled. A module is
active only when its dependencies are active.

## Access control

- One person is one `users` row; the email is the login identity. Person details are in `profiles`.
- Roles are rows (`SUPER_ADMIN`, `ADMIN`, `USER`). Grants live in `user_roles` with
  `scope_type` / `scope_id`; `GLOBAL` uses the all-zero UUID.
- Code checks permissions only: `@RequirePermission('user.manage')` on routes,
  `AuthorizationService.can(userId, permission, scope?)` in services.
- Guard order: `ModuleEnabledGuard` → `JwtAuthGuard` → `PermissionsGuard`.
- Authorization contexts are cached in Redis for 60 seconds and invalidated on role, role-permission
  or status changes. Users waiting for approval have no permissions; blocked users are rejected.

## Authentication

- `POST /v1/auth/otp/request`: 6-digit code, HMAC-SHA256 with a server pepper stored, 10-minute
  validity, resend cooldown, per-email hourly limit, per-IP limit (Redis). Same response whether or
  not the email can sign in.
- `POST /v1/auth/otp/verify`: attempts are counted atomically; the code is locked after the maximum.
  First verification registers the user (USER role; `PENDING_APPROVAL` when approval is required).
- Access token: HS256 JWT, 15 minutes, held in memory by the web app.
- Refresh token: `<sessionId>.<secret>` in an httpOnly, SameSite=Lax cookie on path `/v1/auth`;
  only SHA-256(secret) is stored. Each refresh rotates the token. A rotated token presented again
  within 30 seconds is treated as a parallel refresh (`REFRESH_SUPERSEDED`); later it revokes the
  whole session family (`REFRESH_REUSED`).
- Cookie endpoints reject requests whose `Origin` is not in `WEB_ORIGINS`.
- Identity channels (`IdentityChannel`) are pluggable; `otp_codes.channel` already stores the
  channel so phone OTP can be added without schema changes.

## Settings

Definitions (type, default, validation, secret, public) come from manifests; values live in the
`settings` table. Secrets are encrypted with AES-256-GCM (key id prefix supports rotation) and are
never returned by the API. Public settings are served at `GET /v1/settings/public`. The admin
settings page is generated from the definitions.

## Events

`EventBus.publish(tx, name, payload)` inserts into `event_outbox` inside the caller's transaction.
The relay claims pending rows with `FOR UPDATE SKIP LOCKED`, creates one `event_consumptions` row per
subscribed consumer of an enabled module, and queues a BullMQ job per consumption. Failed consumers
retry with exponential backoff (`events.max_attempts`, `events.backoff_ms`), then show as FAILED in
the admin panel with a retry button. Handlers are declared with `@HandlesEvent(event, consumerId)`
and must be listed in the module manifest; they must be idempotent.

## Notifications

`NotificationsService.send()` queues a delivery; `deliver()` renders the message template
(`{{var}}` escaped in HTML, `{{{var}}}` raw) and sends it through a registered channel. Built-in
channels: `IN_APP` (the `notifications` table) and `EMAIL` (SMTP, Resend, Amazon SES or log,
selected by the `email.provider` setting). SMS and WhatsApp channels are plugins.

## Files

Uploaded images (profile photos, member company logos, group logos) go to S3-compatible storage
(MinIO locally) through `FilesService` in the core. The API checks the first bytes (JPEG, PNG or
WebP only, up to 2 MB), stores each upload under a new random id and serves it at
`GET /v1/files/:id` with a one-year immutable cache header; replacing an image deletes the old
object. Without `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` uploads answer 503
`FILE_STORAGE_NOT_CONFIGURED`. Tests replace the storage with `MemoryFileStorage`.

## Database

- Prisma multi-file schema in `apps/api/prisma/schema` (one file per module) and SQL migrations in
  `apps/api/prisma/migrations`; each manifest lists the migration folders it owns.
- Soft deletes: reads of soft-delete models skip rows with `deleted_at` unless the query filters on
  `deletedAt` (`deletedAt: undefined` includes deleted rows).
- `audit_logs` is append-only (a trigger rejects UPDATE and DELETE).
- Retention: OTP codes are deleted after 24 hours and sessions 30 days after expiry (hourly job).
- Only add columns; never repurpose existing ones.

## Plugins

`@rnp/plugin-sdk` defines the manifest, events, notification channel and plugin runtime contract
(`definePlugin({ manifest, register(context) })`). Plugin tables are prefixed with the plugin key.
`packages/plugin-sdk/template` is a complete notification-channel plugin, and `plugins/hello-world`
is a UI-only plugin that ships with the build. Bundled plugins are listed in
`apps/api/src/plugins/index.ts`; the core `PluginHost` registers each manifest like a module (so it
can be enabled and disabled), calls `register(context)` and wires the returned notification channels
(gated by the enabled flag) and event handlers. Installing plugins at
runtime (permissions prompt, reversible migrations, auto-generated settings page) is delivered in
phase 10; the settings page generation already works for any manifest.
