import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import { defineConfig } from 'vitest/config';

const browser = (width: number, height: number) => ({
  enabled: true,
  headless: true,
  provider: 'playwright',
  viewport: { width, height },
  instances: [
    { browser: 'chromium', context: { locale: 'en-US', timezoneId: 'Asia/Calcutta', reducedMotion: 'reduce' } },
  ],
});

// `npm test` runs the unit tests. `npm run test:stories` plays every story in Chromium, with the money and accessibility
// checks in each Storybook's preview; it needs `npx playwright install chromium` once.
export default defineConfig({
  test: {
    projects: [
      {
        define: { __APP_VERSION__: '"dev"', __APP_COMMIT__: '"dev"', __APP_BUILT__: '"2026-01-01"' },
        esbuild: { jsx: 'automatic' },
        test: {
          name: 'unit',
          include: ['test/**/*.test.ts'],
          // The production build takes most of a minute: CI runs it, and CI=1 npm test does.
          exclude: [
            '**/node_modules/**',
            'test/e2e/**',
            ...(process.env.CI ? [] : ['test/tooling/one-build.test.ts', 'test/desktop/dev-server.test.ts']),
          ],
          // Node 25 and later has a localStorage of its own; the tests bring theirs.
          poolOptions: { forks: { execArgv: ['--no-experimental-webstorage'] } },
        },
      },
      {
        extends: './vite.config.ts',
        plugins: [storybookTest({ configDir: '.storybook' })],
        test: { name: 'storybook', setupFiles: ['.storybook/vitest.setup.ts'], browser: browser(390, 844) },
      },
      {
        extends: './vite.config.ts',
        plugins: [storybookTest({ configDir: '.storybook-desktop' })],
        // Each story is checked again at three widths; the biggest budget needs more than 15 s for it.
        test: {
          name: 'storybook-desktop',
          setupFiles: ['.storybook-desktop/vitest.setup.ts'],
          testTimeout: process.env.CI ? 90_000 : 30_000,
          browser: browser(1440, 900),
        },
      },
    ],
  },
} as never);
