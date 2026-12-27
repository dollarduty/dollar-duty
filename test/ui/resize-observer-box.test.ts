// A ResizeObserver watches the content box unless told otherwise, so it says nothing when only the padding changes.
// The Budget bar's padding is the safe area: turned to landscape and back (iPhone 15, iOS 27.2, home-screen app), the
// bar grew to 111px for one frame and shrank back to 52px with its content box the same 40px throughout, so the
// observer kept 111px as --appbar-h and the list sat 59px below the bar. Every ResizeObserver in the app now names the
// box it measures: border-box where it reads a border-box size (getBoundingClientRect, offset*), content-box where it
// reads client sizes or scrollbar gutters (a scrollbar appearing changes the content box, not the border box).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = new URL('../../src', import.meta.url).pathname;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return /stories|playground/.test(e.name) ? [] : sources(path);
    return /\.tsx?$/.test(e.name) && !/\.stories\.tsx?$/.test(e.name) ? [path] : [];
  });
}

/** Each `<observer>.observe(...)` line of a ResizeObserver in app code. */
const calls = sources(root).flatMap((file) => {
  const text = readFileSync(file, 'utf8');
  const names = [...text.matchAll(/(\w+)\s*(?:=|\?\?=)\s*new ResizeObserver\b/g)].map((m) => m[1]);
  return text
    .split('\n')
    .flatMap((line, i) =>
      names
        .filter((n) => new RegExp(`\\b${n}\\.observe\\(`).test(line))
        .map(() => ({ where: `${file.slice(root.length + 1)}:${i + 1}`, line })),
    );
});

describe('ResizeObserver boxes', () => {
  it('finds the observers', () => {
    expect(calls.length).toBeGreaterThanOrEqual(15);
  });

  it.each(calls.map((c) => [c.where, c.line.trim()]))('%s names its box', (_where, line) => {
    expect(line).toMatch(/box: (?:'(?:border|content)-box'|el === from \? 'content-box' : 'border-box')/);
  });

  it('measures the Budget bar by its border box, so a safe-area change reaches --appbar-h', () => {
    const bar = calls.find((c) => c.where.startsWith('ui/tabs/budget/budget-tab.tsx'));
    expect(bar?.line).toContain("{ box: 'border-box' }");
  });
});
