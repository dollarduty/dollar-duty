// A filter chip's halves under the pointer (2026-12-19): the label and its × each took the page's opaque hover fill,
// which is paler than the chip's own and painted over the chip's outline, so hovering × cut the pill in two. Each half
// now takes the kit's see-through state layer (.k-layer) and no fill of its own, and no rule wipes the layer with a
// `background` shorthand.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse, parseSelectors, readStyles, type Rule } from '../support/css.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;
type Style = Extract<Rule, { kind: 'style' }>;
const STYLE = parse(readStyles(ROOT, 'src/desktop/theme.css').css).filter((r): r is Style => r.kind === 'style');
const PARTS = ['dd-filter-chip-body', 'dd-filter-chip-x'];

/** Every declaration of `props` in a rule whose selector names the class. */
const set = (cls: string, props: string[]) =>
  STYLE.filter((r) => parseSelectors(r.selector).some((s) => new RegExp(`\\.${cls}(?![\\w-])`).test(s))).flatMap((r) =>
    r.declarations.filter((d) => props.includes(d.prop)).map((d) => `${r.selector} { ${d.prop}: ${d.value} }`),
  );

describe('a filter chip under the pointer', () => {
  it.each(PARTS)('%s lays no fill of its own and keeps the layer', (cls) => {
    expect(set(cls, ['background', 'background-image'])).toEqual([]);
    expect(set(cls, ['background-color']).filter((d) => !d.endsWith('transparent }'))).toEqual([]);
  });
  it.each([
    ['src/desktop/accounts/FilterBar.tsx', 'dd-filter-chip-body'],
    ['src/desktop/accounts/FilterBar.tsx', 'dd-filter-chip-x'],
    ['src/desktop/accounts/RegisterTools.tsx', 'dd-filter-chip-x'],
  ])('%s gives %s the state layer', (file, cls) => {
    const src = readFileSync(ROOT + file, 'utf8');
    const classes = [...src.matchAll(/className="([^"]*)"/g)].map((m) => m[1].split(' ')).filter((c) => c.includes(cls));
    expect(classes.length).toBeGreaterThan(0);
    for (const c of classes) expect(c).toContain('k-layer');
  });
});
