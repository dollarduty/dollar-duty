// An icon that points along the line of text, a forward chevron, the Available to Budget arrow, a carry arrow, Back,
// points the other way in a right-to-left language, as iOS mirrors them. Every such icon's <svg> carries `rtl-mirror`,
// which the stylesheet flips under :dir(rtl). Up/down shapes, ticks and crosses are left as they are.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** The path data of every icon that points left or right. */
const DIRECTIONAL = [
  'M9 4.5l7.5 7.5L9 19.5',
  'M9 4.5 16.5 12 9 19.5',
  'M9 5l7 7-7 7',
  'M15 5l-7 7 7 7',
  'M15 4.5 7.5 12l7.5 7.5',
  'M7.5 13h10.2M13.6 8.6l4.4 4.4-4.4 4.4',
  'M1.5 6h8M6.5 2.5L10 6l-3.5 3.5',
  'M9 5h11a1 1 0 011 1v12a1 1 0 01-1 1H9l-6-7z',
];

const root = new URL('../../src/ui', import.meta.url).pathname;
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) && !/\.stories\.tsx$/.test(f) ? [p] : [];
  });

describe('directional icons in right-to-left', () => {
  const unflipped: string[] = [];
  let disclosures = 0;
  for (const file of files(root)) {
    const src = readFileSync(file, 'utf8');
    for (const svg of src.matchAll(/<svg\b[^>]*>[\s\S]*?<\/svg>/g)) {
      // A group's disclosure chevron points down, and turns to point along the line while its group is closed.
      const disclosure = /className=\{`[^`]*\bchevron \$\{closed/.test(svg[0]);
      if (disclosure) disclosures++;
      if (!disclosure && !DIRECTIONAL.some((d) => svg[0].includes(`d="${d}"`))) continue;
      const open = /<svg\b[^>]*>/.exec(svg[0])?.[0] ?? '';
      if (!/class(Name)?=\{?[`"'][^`"']*\brtl-mirror\b/.test(open))
        unflipped.push(`${file.slice(root.length + 1)}: ${open.slice(0, 80)}`);
    }
  }
  it('every icon that points along the line is mirrored', () => {
    expect(unflipped).toEqual([]);
  });
  it('finds the group chevrons it checks, so a change of markup can’t leave them unchecked', () => {
    expect(disclosures).toBeGreaterThan(0);
  });
  it('the stylesheet mirrors them', () => {
    const css = readFileSync(new URL('../../src/styles/ios/components.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.rtl-mirror:dir\(rtl\)\s*\{[^}]*scale:\s*-1 1/);
  });
});
