
import { describe, expect, it } from 'vitest';
import { parse, parseSelectors, readStyles, type Rule } from '../support/css.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;
type Style = Extract<Rule, { kind: 'style' }>;
const STYLE = parse(readStyles(ROOT, 'src/desktop/theme.css').css).filter((r): r is Style => r.kind === 'style');

/** The last value of `prop` in a rule whose selector is the bare class. */
const value = (cls: string, prop: string) =>
  STYLE.filter((r) => parseSelectors(r.selector).includes(`.${cls}`))
    .flatMap((r) => r.declarations.filter((d) => d.prop === prop).map((d) => d.value))
    .at(-1);

describe('a count in a chip or button', () => {
  it('is a circle for one digit', () => {
    expect(value('k-chip-count', 'min-width')).toBe(value('k-chip-count', 'height'));
  });
  it('is filled a clear step off the white button and the dark card', () => {
    const bg = value('k-chip-count', 'background');
    expect(bg).not.toContain('--d-band');
    expect(bg).toBe('light-dark(var(--d-f-card-line), var(--d-n-edge))');
  });
});
