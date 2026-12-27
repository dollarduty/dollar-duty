// @vitest-environment happy-dom
// The Budget tab's number pad: its fill-in amounts read as every other figure on the screen, with the currency sign, and
// when the pad goes, by Done or Cancel, the tab bar under it is sent back (BAR_BACK), whatever the pad's own scroll did.
import { act } from '../support/render';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { category, mountPlan, monthOf } from '../support/plan';
import { BAR_BACK } from '../../src/ui/shell/tab-bar-motion';

const data = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  },
});

// Unmounting cancels the pad's slide (SlideUp), and happy-dom rejects a cancelled animation's `finished` where browsers
// leave it unobserved; only that rejection is let go.
const cancelled = (e: unknown) => {
  if (!(e instanceof Error && e.name === 'AbortError')) throw e;
};
beforeEach(() => void process.on('unhandledRejection', cancelled));
afterEach(() => void process.off('unhandledRejection', cancelled));

let open: ReturnType<typeof mountPlan>[] = [];
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 18) }));
afterEach(() => {
  for (const m of open) m.unmount();
  open = [];
  data.clear();
  vi.useRealTimers();
});

function mountFood() {
  const food = category('A', 'Everyday', 'Food');
  const plan = mountPlan({
    categories: [food],
    months: [monthOf('2026-09', { A: [10000, -4000, 6000] }), monthOf('2026-10', { A: [0, 0, 6000] })],
  });
  open.push(plan);
  return plan;
}

const openPad = (plan: ReturnType<typeof mountPlan>) =>
  act(() => plan.root.querySelector<HTMLButtonElement>('.budget-page:not([inert]) button.cat-row')!.click());
const pad = () => document.querySelector('.keypad-body');

describe('the budget number pad', () => {
  it('writes its fill-in amounts with the currency sign', async () => {
    const plan = mountFood();
    await openPad(plan);
    const amounts = [...document.querySelectorAll('.keypad-fill-amount')].map((a) => a.textContent ?? '');
    expect(amounts.length).toBeGreaterThan(0);
    for (const a of amounts) expect(a).toContain('$');
  });

  it.each(['Cancel', 'Done'])('sends the tab bar back when %s closes it', async (button) => {
    const plan = mountFood();
    const back = vi.fn();
    document.addEventListener(BAR_BACK, back);
    try {
      await openPad(plan);
      expect(pad()).not.toBeNull();
      expect(back).not.toHaveBeenCalled();
      const close = [...pad()!.querySelectorAll('button')].find(
        (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === button,
      )!;
      await act(() => close.click());
      expect(back).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener(BAR_BACK, back);
    }
  });

  it('opens Move Money with its figures in the currency sign too', async () => {
    const plan = mountFood();
    await openPad(plan);
    const move = [...pad()!.querySelectorAll('button')].find((b) => b.textContent?.includes('Move Money'))!;
    await act(() => move.click());
    const figures = [...document.querySelectorAll('ios-sheet .money')].map((m) => m.textContent ?? '');
    expect(figures.length).toBeGreaterThan(0);
    for (const f of figures) expect(f).toContain('$');
  });
});
