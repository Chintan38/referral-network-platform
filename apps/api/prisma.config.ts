import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { defineConfig } from 'prisma/config';

// Load the repository-level .env when it exists. Variables already present in the
// environment (Docker, CI) are never overwritten.
loadEnv({ path: path.resolve(process.cwd(), '../../.env'), quiet: true });

// PRISMA_DB=test points migrate commands at TEST_DATABASE_URL (used by db:migrate:test).
const url =
  process.env.PRISMA_DB === 'test' ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL;

export default defineConfig({
  schema: 'prisma/schema',
  migrations: {
    path: 'prisma/migrations',
    seed: 'node --enable-source-maps dist/cli/seed.js',
  },
  ...(url ? { datasource: { url } } : {}),
});
