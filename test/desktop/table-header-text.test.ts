// A table's column header is named by its text, not by aria-label: axe's empty-table-header fails a <th> with no text a
// screen reader reads, and some readers don't read a header's aria-label for its cells. An icon-only or empty header
// keeps its name in .dd-visually-hidden text (2026-12-12: the register's Flag and Needs review, the Payees' Actions).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, test } from 'vitest';

const ROOT = new URL('../..', import.meta.url).pathname;
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.tsx') ? [p] : [];
  });

test('no desktop column header is an empty cell named only by aria-label', () => {
  const bare = files(join(ROOT, 'src/desktop'))
    .filter((f) => !f.includes('/stories/'))
    .flatMap((f) => {
      const src = readFileSync(f, 'utf8');
      // A <th> that closes itself, or holds nothing but one <Icon />, with an aria-label.
      const found = [...src.matchAll(/<th\b[^>]*\baria-label=[^>]*?(?:\/>|>\s*<Icon\b[^>]*\/>\s*<\/th>)/g)];
      return found.map((m) => `${relative(ROOT, f)}:${src.slice(0, m.index).split('\n').length}`);
    });
  expect(bare).toEqual([]);
});
