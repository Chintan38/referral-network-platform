import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// End-to-end tests: need PostgreSQL (TEST_DATABASE_URL, migrated with `pnpm db:migrate:test`)
// and Redis (TEST_REDIS_URL). Files run one at a time because they share the database.
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['test/e2e/**/*.e2e-spec.ts'],
    environment: 'node',
    setupFiles: ['test/setup-env.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
