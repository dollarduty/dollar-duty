// The desktop view as an installed app. It has its own manifest (its own window, start page and scope,
// apart from the phone's Home Screen app), and it follows the Mac's conventions: the arrow over controls, never the hand.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, test } from 'vitest';

const ROOT = new URL('../..', import.meta.url).pathname;
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(tsx?|css)$/.test(name) ? [path] : [];
  });
}

// Where the manifest is served: dist/desktop/manifest.webmanifest. The landing page at / links it too, on a device that
// gets the desktop (index.html's inline script, test/shell/view-choice.test.ts).
const AT = new URL('https://example.com/desktop/manifest.webmanifest');

test('the desktop page links its own manifest, from any of its pages', () => {
  expect(read('desktop/index.html')).toMatch(/<link rel="manifest" href="\/desktop\/manifest\.webmanifest"/);
});

test('the desktop manifest opens /budget in its own window, title bar overlaid where the browser can', () => {
  const m = JSON.parse(read('src/desktop/manifest.webmanifest'));
  expect(new URL(m.start_url, AT).pathname).toBe('/budget');
  // The whole site: its pages are /budget, /accounts, …
  expect(new URL(m.scope, AT).pathname).toBe('/');
  // Its own id, so the phone's Home Screen app (id "/") and this one install side by side.
  expect(new URL(m.id, AT).pathname).toBe('/budget');
  expect(m.display).toBe('standalone');
  expect(m.display_override).toEqual(['window-controls-overlay']);
  expect(m.description).not.toMatch(/phone/i);
  for (const icon of m.icons) expect(existsSync(join(ROOT, 'public', new URL(icon.src, AT).pathname.slice(1)))).toBe(true);
});

test('the phone keeps its own manifest and words', () => {
  const m = JSON.parse(read('public/manifest.webmanifest'));
  expect(m.display_override).toBeUndefined();
  expect(m.description).toMatch(/from your phone/);
});

// 2026-12-04: everything you can press shows the hand, as YNAB's does (until then controls kept the Mac's arrow).
test('no desktop control takes the arrow back: only a control that is off shows it', () => {
  // The hand is given at no specificity (chrome.css, held by link-cursor.test.ts); an arrow anywhere else would win.
  const arrows = files(join(ROOT, 'src/desktop'))
    .filter((f) => !f.includes('/stories/'))
    .flatMap((f) =>
      readFileSync(f, 'utf8')
        .split('\n')
        .map((line, i, lines) => [line, i, lines.slice(Math.max(0, i - 12), i).join('\n')] as const)
        .filter(([line]) => /cursor:\s*'?default/.test(line))
        // The rule that is off: its selector names :disabled, [data-disabled] or aria-disabled.
        .filter(([, , before]) => !/(:disabled|\[data-disabled\]|aria-disabled)[^{}]*\{[^}]*$/.test(before))
        .map(([, i]) => `${relative(ROOT, f)}:${i + 1}`),
    );
  expect(arrows).toEqual([]);
});
