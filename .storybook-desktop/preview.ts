// What every desktop story shares: the pinned day, the look (Appearance), the direction and the window. Every story
// ends with the money audit (every figure drawn is the engine's, signs on the left, identities hold) and axe in dark
// as well as light, as the phone's stories do.
import type { Decorator, Preview } from '@storybook/react-vite';
import { expectAccessibleInDark } from '../.storybook/axe-dark';
import { freezeClock } from '../.storybook/clock';
import { auditMoney, viewOfStory } from '../src/ui/fixtures/money-audit';
import { expectDesktopFiguresWhole } from '../src/ui/fixtures/money-checks';

freezeClock();

const withLook: Decorator = (Story, context) => {
  const { theme, dir } = context.globals as Record<string, unknown>;
  const root = document.documentElement;
  root.dataset.theme = theme === 'dark' ? 'dark' : 'light';
  root.dir = dir === 'rtl' ? 'rtl' : 'ltr';
  return Story();
};

/** Exported for the width runs in vitest.setup.ts. */
export { settled };

/** Waits until the desktop has drawn its frame (the sidebar's account button, where Sync now is) and its page, not the loading line. */
async function settled(canvas: HTMLElement): Promise<void> {
  const until = Date.now() + 10_000;
  while (Date.now() < until) {
    const text = canvas.textContent ?? '';
    if (canvas.querySelector('.dd-account') && !/Reading the budget|Signing in/.test(text)) {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return;
    }
    await new Promise((r) => setTimeout(r, 30));
  }
  const frame = canvas.querySelector('.dd-account') ? 'account button drawn' : 'no account button';
  throw new Error(`the desktop did not draw its page (${frame}; drawn: "${(canvas.textContent ?? '').slice(0, 200)}")`);
}

const preview: Preview = {
  decorators: [withLook],
  afterEach: async ({ canvasElement, loaded, parameters, globals }) => {
    if (parameters.settled !== false) await settled(canvasElement);
    // A playground turns the checks off (globals: checks), so its options are drawn as they are.
    if (globals.checks === 'off') return;
    const view = viewOfStory(loaded);
    if (view && parameters.moneyAudit !== false) {
      await auditMoney(canvasElement, view);
      // A story whose figures are still cut opts out (`figuresWhole: false`).
      if (parameters.figuresWhole !== false) await expectDesktopFiguresWhole(canvasElement);
    }
    await expectAccessibleInDark(parameters.a11y);
  },
  parameters: {
    layout: 'fullscreen',
    a11y: { test: 'error' },
    viewport: {
      options: {
        desktop: { name: 'Desktop (1440×900)', styles: { width: '1440px', height: '900px' }, type: 'desktop' },
        laptop: { name: 'Small laptop (1100×760)', styles: { width: '1100px', height: '760px' }, type: 'desktop' },
        zoom200: {
          name: '1440×900 at 200% zoom (720×450)',
          styles: { width: '720px', height: '450px' },
          type: 'desktop',
        },
      },
    },
  },
  initialGlobals: { theme: 'light', dir: 'ltr', checks: 'on', viewport: { value: 'desktop', isRotated: false } },
  globalTypes: {
    theme: {
      description: 'Appearance',
      toolbar: {
        title: 'Appearance',
        icon: 'mirror',
        items: [
          { value: 'light', title: 'Light' },
          { value: 'dark', title: 'Dark' },
        ],
        dynamicTitle: true,
      },
    },
    dir: {
      description: 'Text direction',
      toolbar: {
        title: 'Direction',
        icon: 'arrowrightalt',
        items: [
          { value: 'ltr', title: 'Left to right' },
          { value: 'rtl', title: 'Right to left' },
        ],
        dynamicTitle: true,
      },
    },
  },
};

export default preview;
