// The browser checks (test/e2e): WebKit, against the dev server and the sample budget. `npm run test:e2e` runs them;
// the default run leaves them out (vitest.config.ts), because it needs the
// WebKit browser installed.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/e2e/**/*.test.ts'],
    // The phone view's size matrix (responsive.test.ts, and the tests of its rules) is long: it runs from its own scripts, which set RESPONSIVE
    // (npm run test:responsive, test:responsive:quick), and not in the default run or a deploy.
    exclude: process.env.RESPONSIVE ? [] : ['test/e2e/responsive.test.ts', 'test/e2e/responsive-rules.test.ts'],
    reporters: ['verbose', 'json'],
    outputFile: { json: 'reports/e2e/results.json' },
    // Each file has a dev server and a browser of its own: more than two at once fill a CI runner's memory.
    ...(process.env.CI ? { maxWorkers: 2, minWorkers: 1 } : {}),
    testTimeout: 30_000,
    // A poll's own second is too short for the sidebar's fold on a CI runner's two cores.
    expect: { poll: { timeout: 5_000 } },
    hookTimeout: 60_000,
    teardownTimeout: 20_000,
    slowTestThreshold: 2_000,
  },
});
