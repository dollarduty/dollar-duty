// The desktop story project of `npm run test:stories` (vitest.config.ts): each story with the same annotations as in Storybook.
// After a story's own checks at 1440px (preview.ts), the window narrows to 1280, 1024 and 768px, and
// the money audit runs again at each: every figure the engine's, and every one whole. A narrow window has
// no Memo column and fewer months, so these are different layouts, not the same one squeezed.
import * as a11y from '@storybook/addon-a11y/preview';
import { setProjectAnnotations } from '@storybook/react-vite';
import type { Preview } from '@storybook/react-vite';
import { page } from '@vitest/browser/context';
import { auditMoney, viewOfStory } from '../src/ui/fixtures/money-audit';
import { expectDesktopFiguresWhole } from '../src/ui/fixtures/money-checks';
import * as preview from './preview';
import { beforeEach } from 'vitest';

const WIDTHS = [1280, 1024, 768];
const HEIGHT = 900;

const atEachWidth: Preview = {
  afterEach: async ({ canvasElement, loaded, parameters, globals }) => {
    // A story with figures still cut when narrower opts out (`narrowerWidths: false`).
    if (globals.checks === 'off' || parameters.moneyAudit === false || parameters.narrowerWidths === false) return;
    const view = viewOfStory(loaded);
    if (!view) return;
    try {
      for (const width of WIDTHS) {
        await page.viewport(width, HEIGHT);
        // The resize, then the redraw it causes (the columns, the budget's month count).
        await new Promise((r) => setTimeout(r, 50));
        await preview.settled(canvasElement);
        try {
          await auditMoney(canvasElement, view);
          await expectDesktopFiguresWhole(canvasElement);
        } catch (e) {
          throw new Error(`at ${width}px: ${(e as Error).message}`);
        }
      }
    } finally {
      await page.viewport(1440, HEIGHT);
    }
  },
};

setProjectAnnotations([a11y, preview, atEachWidth]);

// Files played in one browser window share its storage: a choice one story keeps (the inspector open) is not the next one's.
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
