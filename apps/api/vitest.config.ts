import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Unit tests: no database or Redis required.
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['test/unit/**/*.spec.ts'],
    environment: 'node',
    setupFiles: ['test/setup-env.ts'],
  },
});
