# syntax=docker/dockerfile:1.7
# Build from the repository root:
#   docker build -f apps/api/Dockerfile --target runtime -t rnp-api .
#   docker build -f apps/api/Dockerfile --target migrate -t rnp-migrate .

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && corepack enable \
  && corepack prepare pnpm@10.28.0 --activate
WORKDIR /app

FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY packages/plugin-sdk/package.json packages/plugin-sdk/
COPY packages/shared/package.json packages/shared/
COPY plugins/hello-world/package.json plugins/hello-world/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
  pnpm install --frozen-lockfile --filter "@rnp/api..."

FROM deps AS build
COPY tsconfig.base.json ./
COPY packages/plugin-sdk packages/plugin-sdk
COPY packages/shared packages/shared
COPY plugins/hello-world plugins/hello-world
COPY apps/api apps/api
# db:generate (part of build) also downloads the Prisma schema engine used by `migrate deploy`.
RUN pnpm --filter @rnp/plugin-sdk build \
  && pnpm --filter @rnp/shared build \
  && pnpm --filter @rnp/plugin-hello-world build \
  && pnpm --filter @rnp/api build \
  && pnpm deploy --legacy --filter @rnp/api --prod /out

# One-off job: applies pending migrations, then exits.
FROM build AS migrate
WORKDIR /app/apps/api
CMD ["pnpm", "exec", "prisma", "migrate", "deploy"]

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:4000/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# The worker uses the same image with: node --enable-source-maps dist/worker.js
CMD ["node", "--enable-source-maps", "dist/main.js"]
