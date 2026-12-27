// The browser checks (test/e2e): WebKit, against the dev server and the sample budget. `npm run test:e2e` runs them;
// the default run leaves them out (vite.config.ts), because it needs the
// WebKit browser installed.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/e2e/**/*.test.ts'],
    // The phone view's size matrix (responsive.test.ts) is long: it runs from its own scripts, which set RESPONSIVE
    // (npm run test:responsive, test:responsive:quick), and not in the default run or a deploy.
    exclude: process.env.RESPONSIVE ? [] : ['test/e2e/responsive.test.ts'],
    reporters: ['verbose', 'json'],
    outputFile: { json: 'reports/e2e/results.json' },
    hookTimeout: 60_000,
    teardownTimeout: 20_000,
    slowTestThreshold: 2_000,
  },
});
