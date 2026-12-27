// A row group opens and closes by animating a one-track grid between 0fr and 1fr (a Budget group's rows, the entry
// sheet's inline calendar). A bare `1fr` track is `minmax(auto, 1fr)`: its floor is the content's min-content height,
// which WebKit caches and does not measure again when only the width changes. Turned to landscape and back on an
// iPhone 15 (home-screen app, iOS 26.5), a group whose "Health & Personal Care" fits one line in landscape and wraps in
// portrait kept its landscape height: 12px short, the last row clipped, the next group's sticky header riding up over
// it. `minmax(0, 1fr)` has no content floor, so the track follows the rows at any width, and it animates the same.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from '../support/css.mjs';

const root = new URL('../../src', import.meta.url).pathname;

function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return /stories|playground/.test(e.name) ? [] : cssFiles(path);
    return e.name.endsWith('.css') ? [path] : [];
  });
}

/** Every grid-template-rows that is a single fr track: the open/close pattern. */
const collapseTracks = cssFiles(root).flatMap((file) =>
  parse(readFileSync(file, 'utf8')).flatMap((r) =>
    r.kind === 'style'
      ? r.declarations
          .filter(
            (d) =>
              d.prop === 'grid-template-rows' &&
              /^(minmax\([^)]*\)|[\d.]+fr)$/.test(d.value.trim()) &&
              d.value.includes('fr'),
          )
          .map((d) => ({ where: `${file.slice(root.length + 1)} ${r.selector}`, value: d.value.trim() }))
      : [],
  ),
);

describe('open/close grids after a rotation', () => {
  it('finds the open/close grids', () => {
    expect(collapseTracks.length).toBeGreaterThanOrEqual(4);
  });

  it.each(collapseTracks.map((t) => [t.where, t.value]))(
    '%s uses a track with no content floor (%s)',
    (_where, value) => {
      expect(value).toMatch(/^minmax\(0(px)?,\s*[\d.]+fr\)$/);
    },
  );
});
