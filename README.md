# Referral Network Platform

Private introductions between professionals: members list who they know (Gives), post what they
need (Asks), and the platform connects both sides through a double opt-in introduction. Every member
also gets a digital visiting card.

The product name is a setting (`platform.name`), so the working name can change without code changes.

This repository is built in phases. **Phase 1** (this state) contains the platform foundation:

- Monorepo: NestJS API (`apps/api`), Next.js web app (`apps/web`), Plugin SDK (`packages/plugin-sdk`),
  shared helpers and types (`packages/shared`), bundled plugins (`plugins/`).
- Core: users, profiles, roles and permissions (scoped grants), settings with encrypted secrets,
  module registry with manifests, transactional event outbox with retries, notification channel
  registry (in-app, email via SMTP / Resend / SES), message templates, append-only audit log,
  UI extension slots.
- Auth module: email OTP sign-in and registration, 15-minute JWT access tokens, rotating refresh
  tokens in an httpOnly cookie with reuse detection, session management.
- Web: sign-in, app shell built from UI extensions, dashboard, notifications, profile, sessions,
  and admin pages for users, roles, modules, settings, message templates, audit log and event deliveries.
- Docker images, production compose with Nginx, GitHub Actions CI.

See [docs/ROADMAP.md](docs/ROADMAP.md) for the phases and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
for how modules, permissions, settings and events work.

## Requirements

- Node.js 22.12 or newer, pnpm 10 (`corepack enable`)
- Docker (for PostgreSQL 16, Redis 7, Mailpit and MinIO in development)

## Local development

Step-by-step installation for Windows, macOS and Linux: [docs/LOCAL_SETUP.md](docs/LOCAL_SETUP.md).

```bash
corepack enable
pnpm install
cp .env.example .env

# PostgreSQL (with the rnp_test database), Redis, Mailpit and MinIO
docker compose up -d

pnpm build:packages      # plugin SDK, shared package and bundled plugins
pnpm db:migrate          # applies prisma/migrations to DATABASE_URL
pnpm db:seed             # syncs modules, writes SEED_* email settings, makes SEED_SUPER_ADMIN_EMAIL a Super Admin,
                         # adds default master data (industries, departments, levels, cities, groups)

pnpm dev:api             # http://localhost:4000/v1  (OpenAPI: http://localhost:4000/v1/docs)
pnpm dev:web             # http://localhost:3000 (in a second terminal)
```

Sign in at http://localhost:3000/login with `admin@example.com`. The code arrives in Mailpit at
http://localhost:8025. With `SEED_EMAIL_PROVIDER=log` the email is printed in the API log instead.

In development the API process also runs the background workers (`API_RUN_WORKERS=true`). In
production the `worker` container runs them.

## Tests

```bash
pnpm db:migrate:test     # once, and after every new migration (uses TEST_DATABASE_URL)
pnpm test                # unit tests: SDK, API, web
pnpm test:e2e            # API end-to-end tests against PostgreSQL and Redis
pnpm lint
pnpm typecheck
pnpm db:drift            # fails when prisma/schema and the migrated database differ
```

## Production

```bash
cp .env.production.example .env.production        # fill every value
bash infra/scripts/generate-secrets.sh            # secrets for .env.production
bash infra/scripts/self-signed-cert.sh your.domain # replace with real certificates later

docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm api node dist/cli/seed.js
```

The `migrate` service applies database migrations before the API starts. Nginx serves the web app
and routes `/v1/*` to the API on the same origin.

To issue a Let's Encrypt certificate, run certbot with the webroot `/var/www/certbot` (the
`certbot-www` volume), copy `fullchain.pem` and `privkey.pem` into `infra/nginx/certs/` and restart
the `nginx` service.

## Layout

```
apps/api            NestJS API (REST /v1), worker process, Prisma schema and migrations
apps/web            Next.js App Router web app
packages/plugin-sdk Manifest, event and channel types; plugin template
packages/shared     API types and helpers used by both apps (OTP rules, company names, network views)
plugins/hello-world Example plugin: menu item, page and dashboard widget
infra               Nginx template, Postgres init script, helper scripts
docs                Architecture and roadmap
```
