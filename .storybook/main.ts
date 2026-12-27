// Storybook is the UI's test harness: every story renders the real components over the demo budget, and
// `npm run test:stories` plays each one in Chromium with axe (vitest.config.ts, project "storybook"). Stories never ship:
// main.tsx reaches none of them, and test/architecture.test.ts keeps it that way.
import type { StorybookConfig } from '@storybook/react-vite';

// The app's own Vite config is loaded too. Its service worker would cache the story iframe like the app, its
// first-paint filler expects the app's index.html, and its page routing is the app's; none belongs in a story.
const APP_ONLY = new Set(['service-worker', 'first-paint-values', 'desktop-pages']);

const config: StorybookConfig = {
  framework: '@storybook/react-vite',
  // The phone's stories; the desktop's (src/desktop/stories) have their own folder, .storybook-desktop, for their own
  // global stylesheet and checks.
  stories: ['../src/ui/**/*.stories.tsx'],
  addons: ['@storybook/addon-docs', '@storybook/addon-a11y', '@storybook/addon-vitest'],
  core: { disableTelemetry: true, ...(process.env.TAILNET_HOST ? { allowedHosts: [process.env.TAILNET_HOST] } : {}) },
  async viteFinal(vite) {
    const keep = (plugins: unknown[]): unknown[] =>
      plugins.flatMap((p) =>
        Array.isArray(p)
          ? [keep(p)]
          : p && typeof p === 'object' && 'name' in p && APP_ONLY.has(String(p.name))
            ? []
            : [p],
      );
    return { ...vite, plugins: keep(vite.plugins ?? []) as typeof vite.plugins };
  },
};

export default config;
