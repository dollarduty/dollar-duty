// @vitest-environment happy-dom
// The inline script in index.html (and in test/e2e/index.html) paints the theme before the first module loads, so it
// cannot import src/adapters/browser. It repeats the rule instead. This test runs each copy and the app's startAppearance over
// every saved choice and every phone setting, and fails if any of them paints differently.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APPEARANCE_KEY, createSettings } from '../../src/engine/prefs';
import { MemoryIO } from '../../src/engine/sync';
import { fillFirstPaint } from '../../build/first-paint';
import { startAppearance } from '../support/app';
import { Origin } from '../support/origin';

const PAGES = ['index.html', 'test/e2e/index.html'];
const ROOT = resolve(__dirname, '../..');
const KEY = APPEARANCE_KEY;
const origin = new Origin(new MemoryIO());

/** A page as the server sends it: the app's key and colors in place of the placeholders. */
function servedPage(page: string): string {
  return fillFirstPaint(readFileSync(resolve(ROOT, page), 'utf8'));
}

/** The body of the first inline <script> of a page, before the module scripts. */
function inlineScript(page: string): string {
  const match = /<script>([\s\S]*?)<\/script>/.exec(servedPage(page));
  if (!match) throw new Error(`${page} has no inline script`);
  return match[1];
}

function paintedBy(run: () => void) {
  document.documentElement.removeAttribute('data-theme');
  document.head.innerHTML = '<meta name="theme-color" content="#f1e6cf" />';
  run();
  return {
    theme: document.documentElement.dataset.theme,
    color: document.querySelector('meta[name="theme-color"]')!.getAttribute('content'),
  };
}

describe('the first paint agrees with the app', () => {
  // Node 26 has its own localStorage global, undefined without --localstorage-file, and it hides happy-dom's. The
  // inline script reads the bare global, so each test gets a fresh page's storage in its place.
  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, String(v)),
      removeItem: (k: string) => void items.delete(k),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  for (const page of PAGES) {
    it(`${page} paints what startAppearance paints, for every choice and phone setting`, () => {
      const script = inlineScript(page);
      for (const saved of [null, 'system', 'light', 'dark', 'sepia']) {
        for (const phoneIsDark of [false, true]) {
          vi.stubGlobal('matchMedia', () => ({ matches: phoneIsDark, addEventListener() {} }));
          // The same saved choice, on both sides: the inline script reads localStorage, the app reads the device.
          if (saved === null) localStorage.removeItem(KEY);
          else localStorage.setItem(KEY, saved);
          if (saved === null) origin.data.delete(KEY);
          else origin.data.set(KEY, saved);
          const inline = paintedBy(() => new Function(script)());
          // A fresh tab each time: the store keeps the choice it last read, as the app's does.
          const fresh = createSettings(
            {
              getItem: (k) => origin.data.get(k) ?? null,
              setItem: (k, v) => void origin.data.set(k, v),
              removeItem: (k) => void origin.data.delete(k),
            },
            { prefix: 'dollar-duty.', defaultAppKey: '' },
          );
          const app = paintedBy(() => startAppearance(fresh));
          expect(inline, `saved=${saved} phoneIsDark=${phoneIsDark}`).toEqual(app);
        }
      }
    });
  }
});

describe('the pages take the first paint’s key and colors from the app, not from a copy', () => {
  for (const page of PAGES) {
    it(`${page} has no key or color of its own`, () => {
      const raw = readFileSync(resolve(ROOT, page), 'utf8');
      expect(raw).not.toContain('dollar-duty.appearance');
      expect(raw).not.toMatch(/#17263c|#f1e6cf/);
      expect(raw).toContain('__APPEARANCE_KEY__');
    });
  }
});
