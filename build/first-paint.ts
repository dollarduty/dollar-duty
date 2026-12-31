// The values the inline first-paint script in index.html (and test/e2e/index.html) needs. That script runs before any
// module loads, so it cannot import the app; this plugin writes the app's own constants into the page at build and
// serve time, so the key and the colors live in one place.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { DESKTOP_MIN_SCREEN, DESKTOP_MIN_WINDOW, VIEW_KEY } from '../src/engine/prefs/view';
import { APPEARANCE_KEY } from '../src/engine/prefs';
import { THEME_COLOR } from '../src/ui/shell/appearance';
import { FITS, LAUNCH_SCREEN_ENABLED } from '../src/ui/shell/launch/launch-state';
import { stillHtml } from '../src/ui/shell/launch/still';
import { TOKEN_KEY } from '../src/adapters/dropbox';
import { SERVER_KEY } from '../src/adapters/browser/server';

const VALUES: Record<string, string> = {
  __APPEARANCE_KEY__: APPEARANCE_KEY,
  __THEME_LIGHT_COLOR__: THEME_COLOR.light,
  __THEME_DARK_COLOR__: THEME_COLOR.dark,
  __VIEW_KEY__: VIEW_KEY,
  __DESKTOP_MIN_SCREEN__: String(DESKTOP_MIN_SCREEN),
  __DESKTOP_MIN_WINDOW__: String(DESKTOP_MIN_WINDOW),
  // What says this browser is signed in: the self-hosted build's is its own.
  __TOKEN_KEY__: process.env.VITE_SELF_HOST === '1' ? SERVER_KEY : TOKEN_KEY,
  __LAUNCH_WIDEST__: String(FITS.widest),
  __LAUNCH_TALL_PER_WIDE__: String(FITS.tallPerWide),
  __LAUNCH_PLUS__: String(FITS.plus),
};

/** The launch picture's first frame, with its own rules: the stylesheet is not there yet when it shows in development. */
const still = () =>
  stillHtml(
    readFileSync(resolve(import.meta.dirname, '../src/styles/shell/launch.css'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\s+/g, ' '),
  );

/** `html` with each placeholder replaced by the app's value for it. */
export function fillFirstPaint(html: string, enabled = LAUNCH_SCREEN_ENABLED): string {
  return html
    .replace(
      /__(?:APPEARANCE_KEY|THEME_LIGHT_COLOR|THEME_DARK_COLOR|VIEW_KEY|DESKTOP_MIN_SCREEN|DESKTOP_MIN_WINDOW|TOKEN_KEY|LAUNCH_WIDEST|LAUNCH_TALL_PER_WIDE|LAUNCH_PLUS)__/g,
      (placeholder) => VALUES[placeholder],
    )
    .replace('__LAUNCH_SCREEN_ENABLED__', String(enabled))
    .replace('<!--launch-still-->', enabled ? still() : '');
}

export function firstPaintValues(): Plugin {
  return {
    name: 'first-paint-values',
    transformIndexHtml: (html) => fillFirstPaint(html),
  };
}
