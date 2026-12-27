// The desktop view's Storybook: the real desktop components (React 19, Actual's parts, react-aria), not mocks, over
// budgets the real engine reads. The same framework and Vite config as the phone's (.storybook), but its own folder:
// each Storybook's preview loads its view's global stylesheet and checks (the phone's src/styles.css would restyle the
// desktop's figures the money audit measures). `npm test` plays every story with axe in light and dark.
import type { StorybookConfig } from '@storybook/react-vite';

// The app's own Vite config is loaded too; its service worker, first-paint filler and page routing belong to the app.
const APP_ONLY = new Set(['service-worker', 'first-paint-values', 'desktop-pages']);

const config: StorybookConfig = {
  framework: '@storybook/react-vite',
  stories: ['../src/desktop/stories/*.stories.tsx'],
  addons: ['@storybook/addon-a11y', '@storybook/addon-vitest'],
  core: { disableTelemetry: true },
  async viteFinal(vite) {
    const keep = (plugins: unknown[]): unknown[] =>
      plugins.flatMap((p) =>
        Array.isArray(p)
          ? [keep(p)]
          : p && typeof p === 'object' && 'name' in p && APP_ONLY.has(String(p.name))
            ? []
            : [p],
      );
    return { ...vite, base: '/', plugins: keep(vite.plugins ?? []) as typeof vite.plugins };
  },
};

export default config;
