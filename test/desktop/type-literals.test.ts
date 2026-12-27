// The type rule, beside the colour rule (colour-literals.test.ts): the desktop draws every size, weight and line height
// from a role in src/desktop/theme.css (--fs-*, --fw-*, --lh-*), so the app keeps one type scale and a reader's text
// size setting reaches all of it. A number anywhere else is a size off the scale.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = new URL('../..', import.meta.url).pathname;
const DESKTOP = join(ROOT, 'src/desktop');
/** The one file that may hold type values. */
const TOKENS = 'src/desktop/theme.css';
/** Storybook's playgrounds try sizes out; they are stories, never shipped. */
const STORIES = 'src/desktop/stories/';

/** A declaration of size, weight or line height, in CSS or as a style object's key, and its value. */
const DECL = /(font-size|font-weight|line-height|fontSize|fontWeight|lineHeight)\s*:\s*([^;,}\n]+)/g;

/** A value is allowed when it names a token (in any expression), inherits, or is a line height set in px to centre
 *  text in a row of fixed height (the budget table's rows). */
function allowed(prop: string, value: string): boolean {
  const v = value.trim().replace(/^['"]|['"]$/g, '');
  if (/^(inherit|normal)$/.test(v)) return true;
  if (/^(font-size|fontSize)$/.test(prop)) return /var\(--fs-[a-z]+/.test(v) || v.startsWith('var(--k-chip-font');
  if (/^(font-weight|fontWeight)$/.test(prop)) return /var\(--fw-[a-z]+\)/.test(v) && !/\b\d{3}\b/.test(v);
  return /var\(--lh-[a-z]+\)/.test(v) || /^\d+px$/.test(v) || v === 'var(--dd-row)' || /^`?\$\{/.test(v);
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return /\.(css|tsx?)$/.test(e.name) ? [path] : [];
  });
}

describe('no type literal outside the token file', () => {
  it('src/desktop draws sizes, weights and line heights only from theme.css roles', () => {
    const found: string[] = [];
    for (const file of sources(DESKTOP)) {
      const name = relative(ROOT, file);
      if (name === TOKENS || name.startsWith(STORIES)) continue;
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/^\s*(\/\/|\/?\*)/.test(line)) return;
          for (const m of line.matchAll(DECL)) if (!allowed(m[1], m[2])) found.push(`${name}:${i + 1} ${m[1]}: ${m[2].trim()}`);
        });
    }
    expect(found).toEqual([]);
  });

  it('letter spacing is a theme.css role too: capitals spaced open, titles a touch tight', () => {
    const found: string[] = [];
    const SPACING = /(letter-spacing|letterSpacing)\s*:\s*([^;,}\n]+)/g;
    for (const file of sources(DESKTOP)) {
      const name = relative(ROOT, file);
      if (name === TOKENS || name.startsWith(STORIES)) continue;
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/^\s*(\/\/|\/?\*)/.test(line)) return;
          for (const m of line.matchAll(SPACING)) {
            const v = m[2].trim().replace(/^['"]|['"]$/g, '');
            if (!/^(normal|inherit)$/.test(v) && !/^var\(--ls-[a-z]+\)$/.test(v) && !/^(type|t)\./.test(v)) found.push(`${name}:${i + 1} ${m[1]}: ${v}`);
          }
        });
    }
    expect(found).toEqual([]);
  });

  it('content outranks chrome: the sidebar’s accounts are smaller than the budget’s names, every balance one size', () => {
    const tokens = readFileSync(join(ROOT, TOKENS), 'utf8');
    const px = (role: string) => Number(new RegExp(`--fs-${role}:\\s*([\\d.]+)rem`).exec(tokens)![1]) * 16;
    /** The font-size role a rule's block sets, by its exact selector. */
    const role = (file: string, selector: string) => {
      const css = readFileSync(join(ROOT, file), 'utf8');
      const at = css.indexOf(`\n${selector} {`);
      expect(at, `${file}: ${selector}`).toBeGreaterThan(-1);
      const block = css.slice(at, css.indexOf('}', at));
      return /font-size:\s*var\(--fs-([a-z]+)\)/.exec(block)?.[1];
    };
    const side = role('src/desktop/app/chrome.css', '.dd-side')!;
    const name = role('src/desktop/budget/budget.css', 'table.dd-budget tr.dd-cat > :is(td, th).dd-name')!;
    const figure = role('src/desktop/budget/budget.css', 'table.dd-budget tr.dd-cat > :is(td, th)')!;
    const balance = role('src/desktop/app/chrome.css', '.dd-acct .money')!;
    const pill = role('src/desktop/app/chrome.css', '.dd-acct .neg.flag')!;
    expect(px(side)).toBeLessThan(px(name));
    expect(px(name)).toBeGreaterThan(px(figure));
    expect(px(balance)).toBeLessThan(px(side));
    expect(pill).toBe(balance);
    // A group's head sets no size of its own: its total is the accounts' balance size.
    expect(role('src/desktop/app/chrome.css', 'button.dd-acct.head')).toBeUndefined();
  });

  it('every size on the scale is at least 12px and set in rem, so a reader’s text size setting scales it', () => {
    const css = readFileSync(join(ROOT, TOKENS), 'utf8');
    const sizes = [...css.matchAll(/--fs-([a-z]+):\s*([\d.]+)rem/g)].map((m) => ({ role: m[1], px: Number(m[2]) * 16 }));
    expect(sizes.map((s) => s.role)).toEqual(['caption', 'small', 'body', 'heading', 'title', 'display']);
    for (const s of sizes) expect(s.px, s.role).toBeGreaterThanOrEqual(12);
  });
});
