// The phone has one motion language (src/styles/ios/tokens.css names its roles, ios/motion.css holds its keyframes):
// every transition and animation takes its duration, delay and easing from the tokens, so a chart in Reports and one in
// a category's sheet arrive alike, and a fold on Accounts moves as the Budget tab's does. A rule that writes its own
// `320ms` or `cubic-bezier(…)` drifts from the rest; this keeps them out. The landing
// page names the slower ones of its own once, on `.landing` (landing/landing.css). Allowed as written: 0s and 1ms (no motion),
// and the timing of an endless loop (a spinner, a caret's blink), which is no transition between two states.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from '../support/css.mjs';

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
