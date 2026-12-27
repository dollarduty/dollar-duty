import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { __APP_VERSION__: '"dev"', __APP_COMMIT__: '"dev"', __APP_BUILT__: '"2026-01-01"' },
  esbuild: { jsx: 'automatic' },
  test: {
    include: ['test/**/*.test.ts'],
    // Node 25 and later has a localStorage of its own; the tests bring theirs.
    poolOptions: { forks: { execArgv: ['--no-experimental-webstorage'] } },
  },
});
