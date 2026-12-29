// Dark is one darkness: the desktop draws each kind of surface at about the lightness of the phone's grey, tinted its
// midnight navy (the phone stays grey until it follows). Its cards are the exception: they sit at the page's darkness.
import { describe, expect, it } from 'vitest';
import { parseColour, rgbaToOklch } from '../../src/theme/colour';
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
  const navy = (role: string) => {
    const [L, C, H] = rgbaToOklch(rgba(role, desktop));
    expect(C, `${role} is tinted`).toBeGreaterThan(0.01);
    expect(Math.abs(H - 276), `${role} is navy`).toBeLessThan(5);
    return L;
  };
  it.each([
    ['the page', '--ios-grouped-bg', '--d-page'],
    ['a group band', '--pr-band', '--d-band'],
    ["a budget group's row", '--pr-band', '--d-group-band'],
    ["a band's rule", '--pr-band-line', '--d-card-line'],
    ["a row's line", '--pr-line', '--d-line'],
  ])('%s', (_, onPhone, onDesktop) => {
    expect(parseColour(phone[onPhone] ?? '')).not.toBeNull();
    expect(Math.abs(rgbaToOklch(rgba(onPhone, phone))[0] - navy(onDesktop))).toBeLessThan(0.015);
  });
  it("a card, and the budget's rows, sit at the page's darkness", () => {
    expect(Math.abs(navy('--d-card') - navy('--d-page'))).toBeLessThan(0.006);
  });
});
