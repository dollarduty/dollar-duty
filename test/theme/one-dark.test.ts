// Dark is one darkness: the phone and the desktop draw each kind of surface in the same grey.
import { describe, expect, it } from 'vitest';
import { parseColour } from '../../src/theme/colour';
import { deltaE } from '../../src/theme/look-rules';
import { definitions, parse, parseSelectors, readStyles, resolveTokens } from '../support/css.mjs';
import { rgba, scheme } from '../support/contrast';

const ROOT = new URL('../..', import.meta.url).pathname;

function dark(sheet: string): Record<string, string | null> {
  const root: Record<string, string> = {};
  const over: Record<string, string> = {};
  for (const rule of parse(readStyles(ROOT, sheet).css)) {
    if (rule.kind !== 'style' || rule.contexts.length) continue;
    const selectors = parseSelectors(rule.selector);
    if (selectors.includes(':root')) Object.assign(root, definitions(rule));
    if (selectors.includes(":root[data-theme='dark']")) Object.assign(over, definitions(rule));
  }
  const resolved = resolveTokens({ ...root, ...over }) as Record<string, string | null>;
  return Object.fromEntries(Object.entries(resolved).map(([k, v]) => [k, v === null ? null : scheme(v, 'dark')]));
}

describe('dark is as dark on the phone as on the desktop', () => {
  const phone = dark('src/styles/tokens-shared.css');
  const desktop = dark('src/desktop/look.css');
  it.each([
    ['the page', '--ios-grouped-bg', '--d-page'],
    ['a card', '--ios-card', '--d-card'],
    ["the budget's rows", '--pr-row', '--d-card'],
    ['a group band', '--pr-band', '--d-band'],
    ["a band's rule", '--pr-band-line', '--d-card-line'],
    ["a row's line", '--pr-line', '--d-line'],
  ])('%s', (_, onPhone, onDesktop) => {
    expect(parseColour(phone[onPhone] ?? '')).not.toBeNull();
    // A hex and an oklch() rounded to a tenth of a percent: the same grey to within one step of 255.
    expect(deltaE(rgba(onPhone, phone), rgba(onDesktop, desktop))).toBeLessThan(0.004);
  });
});
