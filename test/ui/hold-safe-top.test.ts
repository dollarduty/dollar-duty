// Turned from landscape back to portrait (iPhone 15, iOS 27.2, home-screen app), iOS reported a 59px top safe area for
// about 300ms, between the resize that changes the width and the resize after orientationchange; at rest it is 0 both
// ways. The Budget bar and its month title, padded by it, jumped down and back. The top inset is now read through
// --safe-top, which holds the inset from before the turn until the turn settles.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installSafeTopHold } from '../../src/ui/kit/hold-safe-top';

type Win = Parameters<typeof installSafeTopHold>[0];

function fakeWindow() {
  const listeners = new Map<string, () => void>();
  const vars = new Map<string, string>();
  const device = { inset: '0px' };
  const win = {
    innerWidth: 393,
    addEventListener: (type: string, fn: () => void) => listeners.set(type, fn),
    removeEventListener: (type: string) => listeners.delete(type),
    getComputedStyle: () => ({ paddingTop: device.inset }),
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms) as unknown as number,
    clearTimeout: (t: number) => clearTimeout(t),
    document: {
      documentElement: {
        style: { setProperty: (k: string, v: string) => vars.set(k, v), removeProperty: (k: string) => vars.delete(k) },
      },
      createElement: () => ({ setAttribute() {}, style: {}, remove() {} }),
      body: { appendChild() {} },
    },
  };
  const fire = (type: string) => listeners.get(type)?.();
  const resize = (width: number) => {
    win.innerWidth = width;
    fire('resize');
  };
  return { win, device, vars, fire, resize };
}

describe('the top inset during a turn', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("keeps the inset from before the turn while iOS reports a passing one, then follows the device's again", () => {
    const { win, device, vars, fire, resize } = fakeWindow();
    const stop = installSafeTopHold(win as unknown as Win);
    // To landscape and settled.
    resize(852);
    fire('orientationchange');
    resize(852);
    expect(vars.has('--safe-top')).toBe(false);
    // Back to portrait: the iPhone's own order of events.
    device.inset = '59px';
    resize(393);
    expect(vars.get('--safe-top')).toBe('0px');
    resize(393);
    expect(vars.get('--safe-top')).toBe('0px');
    fire('orientationchange');
    expect(vars.get('--safe-top')).toBe('0px');
    device.inset = '0px';
    resize(393);
    expect(vars.has('--safe-top')).toBe(false);
    stop();
  });

  it('lets go on its own when no orientationchange comes (an iPad split view)', () => {
    const { win, vars, resize } = fakeWindow();
    const stop = installSafeTopHold(win as unknown as Win);
    resize(600);
    expect(vars.has('--safe-top')).toBe(true);
    vi.advanceTimersByTime(1500);
    expect(vars.has('--safe-top')).toBe(false);
    stop();
  });
});

const root = new URL('../../src', import.meta.url).pathname;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return /stories|playground/.test(e.name) ? [] : sources(path);
    return /\.(css|tsx?)$/.test(e.name) && !/\.stories\.tsx?$/.test(e.name) ? [path] : [];
  });
}

/** Each line that reads the top inset, except the hold's own probe and comments. */
const uses = sources(root)
  .filter((file) => !file.endsWith('hold-safe-top.ts'))
  .flatMap((file) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .map((line, i) => ({ where: `${file.slice(root.length + 1)}:${i + 1}`, line }))
      .filter(({ line }) => line.includes('safe-area-inset-top') && !/^\s*(\/\/|\/?\*)/.test(line)),
  );

describe('reading the top inset', () => {
  it('finds the places that read it', () => {
    expect(uses.length).toBeGreaterThanOrEqual(15);
  });

  it.each(uses.map((u) => [u.where, u.line.trim()]))('%s reads it through --safe-top', (_where, line) => {
    expect(line.replaceAll('var(--safe-top, env(safe-area-inset-top))', '')).not.toContain('safe-area-inset-top');
  });
});
