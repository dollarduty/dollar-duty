// The phone has one motion language (src/styles/ios/tokens.css names its roles, ios/motion.css holds its keyframes):
// every transition and animation takes its duration, delay and easing from the tokens, so a chart in Reports and one in
// a category's sheet arrive alike, and a fold on Accounts moves as the Budget tab's does. A rule that writes its own
// `320ms` or `cubic-bezier(…)` drifts from the rest; this keeps them out. The landing
// page names the slower ones of its own once, on `.landing` (landing/landing.css). Allowed as written: 0s and 1ms (no motion),
// and the timing of an endless loop (a spinner, a caret's blink), which is no transition between two states.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse, parseSelectors } from '../support/css.mjs';

const root = new URL('../../src/styles', import.meta.url).pathname;

function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    // The desktop view keeps its own, desktop-paced motion.
    if (e.isDirectory()) return e.name === 'desktop' ? [] : cssFiles(path);
    return e.name.endsWith('.css') && e.name !== 'tokens.css' ? [path] : [];
  });
}

/** A declaration's value with every var(…) taken out, fallbacks and all. */
function withoutVars(value: string): string {
  let out = value;
  for (let before = ''; before !== out; ) {
    before = out;
    out = out.replace(/var\([^()]*(\([^()]*\)[^()]*)*\)/g, '');
  }
  return out;
}

type Rule = { kind: string; selector?: string; declarations?: { prop: string; value: string }[]; rules?: Rule[] };
const flat = (rules: Rule[]): Rule[] => rules.flatMap((r) => [r, ...flat(r.rules ?? [])]);

const timed = cssFiles(root).flatMap((file) =>
  flat(parse(readFileSync(file, 'utf8')) as Rule[]).flatMap((r) =>
    r.kind === 'style'
      ? (r.declarations ?? [])
          .filter((d) => /^(transition|animation)(-|$)/.test(d.prop) && !/\binfinite\b/.test(d.value))
          .map((d) => ({ where: `${file.slice(root.length + 1)} ${r.selector} { ${d.prop} }`, value: d.value }))
      : [],
  ),
);

describe('motion comes from the tokens', () => {
  it('finds the phone’s transitions and animations', () => {
    expect(timed.length).toBeGreaterThan(60);
  });

  it('writes no duration, delay or curve of its own', () => {
    const own = timed.flatMap(({ where, value }) => {
      const bare = withoutVars(value);
      const times = (bare.match(/(?<![\w-])\d*\.?\d+m?s\b/g) ?? []).filter((t) => !/^(0s|1ms)$/.test(t));
      const curves = bare.match(/cubic-bezier\([^)]*\)|linear\([^)]*\)/g) ?? [];
      return [...times, ...curves].map((t) => `${where}: ${t}`);
    });
    expect(own).toEqual([]);
  });
});

/** The Cover bar presses with the same tokens and values as Available to Budget (.atb). */
describe('the Cover bar presses as Ready to Assign does', () => {
  type CssRule = { kind: string; selector?: string; declarations?: { prop: string; value: string }[]; contexts: string[] };
  const rulesOf = (file: string) => parse(readFileSync(join(root, file), 'utf8')) as CssRule[];
  const value = (rules: CssRule[], selector: string, prop: string, at = '') =>
    rules
      .filter(
        (r) =>
          r.kind === 'style' &&
          !!r.selector &&
          parseSelectors(r.selector).includes(selector) &&
          (at ? r.contexts.includes(at) : r.contexts.length === 0),
      )
      .flatMap((r) => r.declarations?.filter((d) => d.prop === prop) ?? [])
      .at(-1)?.value;
  const budget = rulesOf('budget-tab/budget-tab.css');
  const components = rulesOf('ios/components.css');
  const REDUCED = '@media (prefers-reduced-motion: reduce)';

  it('grows, glows and springs with the same tokens and values as .atb', () => {
    const segments = (text?: string) => (text ?? '').split(',').map((s) => s.trim());
    const atbScale = segments(value(components, '.atb', 'transition')).find((s) => s.startsWith('scale '));
    expect(atbScale).toBe('scale var(--ios-duration-release) var(--ios-spring-bouncy)');
    expect(segments(value(budget, '.cover-bar', 'transition'))).toContain(atbScale);

    expect(value(budget, '.cover-bar:active', 'scale')).toBe(value(components, '.atb:active', 'scale'));
    expect(value(budget, '.cover-bar:active', 'scale')).toBe('1.03');

    for (const prop of ['background', 'transition', 'opacity']) {
      expect(value(budget, '.cover-bar::before', prop)).toBe(value(components, '.atb::before', prop));
    }
    expect(value(budget, '.cover-bar::before', 'background')).toBe('var(--ios-press-glow)');
    expect(value(budget, '.cover-bar::before', 'transition')).toBe('opacity var(--ios-duration-highlight) ease-out');
    expect(value(budget, '.cover-bar::before', 'opacity')).toBe('0');

    expect(value(budget, '.cover-bar:active::before', 'opacity')).toBe(value(components, '.atb:active::before', 'opacity'));
    expect(value(budget, '.cover-bar:active::before', 'opacity')).toBe('1');
    expect(value(budget, '.cover-bar:active::before', 'transition-duration')).toBe('0s');
  });

  it('does not scale under reduced motion', () => {
    expect(value(budget, '.cover-bar:active', 'scale', REDUCED)).toBe('none');
    expect(value(components, '.atb:active', 'scale', REDUCED)).toBe('none');
  });
});
