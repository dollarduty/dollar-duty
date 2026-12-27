// Turned to landscape and back (iPhone 15, iOS 27.2, home-screen app), the Budget tab's page was left scrolled 59px
// although it is locked with overflow: hidden. WebKit then hit-tested the fixed bar and list 59px above where it painted
// them: taps landed on the wrong things and the bottom strip hit the bare page. After a turn, a locked page is put back
// at the top the moment iOS scrolls it (a timer left it scrolled for about 230ms: the list jumped up and back); a page
// that scrolls, or one scrolled to show a focused text field, is left alone.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installRotateUnstick, unstickLockedPage } from '../../src/ui/kit/rotate-unstick';

function fakeWindow({ overflowY = 'hidden', active = { tagName: 'BODY' } as Partial<HTMLInputElement> } = {}) {
  const listeners = new Map<string, () => void>();
  const win = {
    innerWidth: 393,
    scrollX: 0,
    scrollY: 0,
    scrollTo: vi.fn((x: number, y: number) => {
      win.scrollX = x;
      win.scrollY = y;
    }),
    addEventListener: (type: string, fn: () => void) => listeners.set(type, fn),
    removeEventListener: (type: string) => listeners.delete(type),
    getComputedStyle: () => ({ overflowY }),
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms) as unknown as number,
    clearTimeout: (t: number) => clearTimeout(t),
    document: { documentElement: {}, activeElement: active },
  };
  const resize = (width: number) => {
    win.innerWidth = width;
    listeners.get('resize')?.();
  };
  return { win, resize, listeners };
}

type Win = Parameters<typeof unstickLockedPage>[0];

describe('a locked page after a turn', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('is put back at the top when a turn leaves it scrolled', () => {
    const { win, resize } = fakeWindow();
    installRotateUnstick(win as unknown as Win);
    resize(852);
    resize(393);
    // iOS scrolls it a moment after the width changes back.
    vi.advanceTimersByTime(100);
    win.scrollY = 59;
    vi.advanceTimersByTime(2000);
    expect(win.scrollY).toBe(0);
  });

  it('is put back in the same frame iOS scrolls it, before it is drawn', () => {
    const { win, resize, listeners } = fakeWindow();
    installRotateUnstick(win as unknown as Win);
    resize(852);
    resize(393);
    vi.advanceTimersByTime(330);
    win.scrollY = 59;
    listeners.get('scroll')?.();
    expect(win.scrollY).toBe(0);
  });

  it('is left alone when it can scroll', () => {
    const { win } = fakeWindow({ overflowY: 'auto' });
    win.scrollY = 59;
    expect(unstickLockedPage(win as unknown as Win)).toBe(false);
    expect(win.scrollTo).not.toHaveBeenCalled();
  });

  it('is left alone while a text field is focused', () => {
    const { win } = fakeWindow({ active: { tagName: 'INPUT', type: 'text' } });
    win.scrollY = 120;
    expect(unstickLockedPage(win as unknown as Win)).toBe(false);
  });

  it('is not touched by a height-only resize (the keyboard)', () => {
    const { win, listeners } = fakeWindow();
    installRotateUnstick(win as unknown as Win);
    win.scrollY = 120;
    listeners.get('resize')?.();
    vi.advanceTimersByTime(3000);
    expect(win.scrollTo).not.toHaveBeenCalled();
  });
});
