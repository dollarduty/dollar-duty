// @vitest-environment happy-dom
// Touch and hold on a row opens its menu (src/ui/kit/hold-menu.tsx): the touch that opened it never also taps the row,
// a short tap still does, a finger that moves first is a scroll, and on a list that reorders (reorder.ts) a drag after
// the hold leaves the menu and moves the row. A transaction's menu offers what its state allows.
import { createElement as h, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOLD_MENU_MS, type MenuItem, useHoldMenu, useReorder } from '../../src/ui/kit';
import { transactionMenu } from '../../src/ui/sheets/entry/transaction-menu';
import type { Transaction } from '../../src/engine/budget/model';
import { act, render } from '../support/render';

const items = (onSelect = () => {}): MenuItem[][] => [[{ label: 'Edit', icon: null, onSelect }]];

function Row({ onTap, groups }: { onTap: () => void; groups: MenuItem[][] | null }) {
  const ref = useRef<HTMLButtonElement>(null);
  const held = useHoldMenu(ref, groups, { label: 'Row' });
  return h('div', null, h('button', { type: 'button', ref, id: 'row', onClick: onTap }, 'Rent'), held);
}

function List({ onMove, onTap }: { onMove: (from: number, to: number) => void; onTap: () => void }) {
  const list = useRef<HTMLDivElement>(null);
  useReorder(list, onMove, undefined, undefined, true);
  return h('div', { ref: list, id: 'list' }, h(MenuRow, { id: 'a', onTap }), h(MenuRow, { id: 'b', onTap }));
}
function MenuRow({ id, onTap }: { id: string; onTap: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const held = useHoldMenu(ref, items(), { label: id });
  return h('button', { type: 'button', ref, id, onClick: onTap }, id, held);
}

const point = (type: string, x = 10, y = 10) =>
  new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 3,
    pointerType: 'touch',
    isPrimary: true,
    button: type === 'pointermove' ? -1 : 0,
    clientX: x,
    clientY: y,
  });
const el = (id: string) => document.getElementById(id) as HTMLElement;
const menu = () => document.querySelector('.hold-menu');

let host: HTMLElement;
beforeEach(() => {
  vi.useFakeTimers();
  // happy-dom draws no animations; the row's sink only needs a handle to cancel.
  HTMLElement.prototype.animate = () => ({ cancel() {} }) as unknown as Animation;
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  render(null, host);
  host.remove();
  vi.useRealTimers();
});

describe('touch and hold', () => {
  it('opens the menu, and the touch that opened it does not tap the row', async () => {
    const onTap = vi.fn();
    render(h(Row, { onTap, groups: items() }), host);
    await act(() => el('row').dispatchEvent(point('pointerdown')));
    await act(() => vi.advanceTimersByTime(HOLD_MENU_MS + 20));
    expect(menu()).not.toBeNull();
    // However long the finger rested, its lift and the click it makes are the menu's.
    await act(() => vi.advanceTimersByTime(1500));
    await act(() => {
      document.dispatchEvent(point('pointerup'));
      el('row').click();
    });
    expect(onTap).not.toHaveBeenCalled();
    expect(menu()).not.toBeNull();
  });

  it('lets a short tap through as a tap', async () => {
    const onTap = vi.fn();
    render(h(Row, { onTap, groups: items() }), host);
    await act(() => el('row').dispatchEvent(point('pointerdown')));
    await act(() => vi.advanceTimersByTime(120));
    await act(() => {
      document.dispatchEvent(point('pointerup'));
      el('row').click();
    });
    await act(() => vi.advanceTimersByTime(HOLD_MENU_MS));
    expect(onTap).toHaveBeenCalledOnce();
    expect(menu()).toBeNull();
  });

  it('takes a finger that moves before the hold as a scroll', async () => {
    render(h(Row, { onTap: () => {}, groups: items() }), host);
    await act(() => el('row').dispatchEvent(point('pointerdown')));
    await act(() => document.dispatchEvent(point('pointermove', 10, 30)));
    await act(() => vi.advanceTimersByTime(HOLD_MENU_MS + 20));
    expect(menu()).toBeNull();
  });

  it('lets nothing on the page be selected while the finger rests, and selection back once it lifts', async () => {
    // iOS starts its own text selection on a long press, near when the menu opens. Seen on a phone: the whole page
    // selected behind the menu. Neither the row nor the menu layer over it may start one.
    render(h(Row, { onTap: () => {}, groups: items() }), host);
    const p = document.createElement('p');
    p.textContent = 'Spent ₹731.00';
    document.body.append(p);
    const selectStart = () => {
      const e = new Event('selectstart', { bubbles: true, cancelable: true });
      p.dispatchEvent(e);
      return e.defaultPrevented;
    };
    await act(() => el('row').dispatchEvent(point('pointerdown')));
    expect(selectStart()).toBe(true);
    expect(document.documentElement.classList.contains('holding')).toBe(true);
    // A selection iOS made just before the menu came up is cleared as it opens.
    getSelection()?.selectAllChildren(p);
    await act(() => vi.advanceTimersByTime(HOLD_MENU_MS + 20));
    expect(menu()).not.toBeNull();
    expect(getSelection()?.toString()).toBe('');
    expect(selectStart()).toBe(true);
    await act(() => document.dispatchEvent(point('pointerup')));
    expect(selectStart()).toBe(false);
    expect(document.documentElement.classList.contains('holding')).toBe(false);
    p.remove();
  });

  it('gives selection back when a short tap or a scroll ends the hold early', async () => {
    render(h(Row, { onTap: () => {}, groups: items() }), host);
    await act(() => el('row').dispatchEvent(point('pointerdown')));
    await act(() => document.dispatchEvent(point('pointerup')));
    expect(document.documentElement.classList.contains('holding')).toBe(false);
    await act(() => el('row').dispatchEvent(point('pointerdown')));
    await act(() => document.dispatchEvent(point('pointermove', 10, 60)));
    expect(document.documentElement.classList.contains('holding')).toBe(false);
  });

  it('keeps selection off through the pointer cancel iOS sends as its own long press begins, until the finger lifts', async () => {
    render(h(Row, { onTap: () => {}, groups: items() }), host);
    await act(() => el('row').dispatchEvent(point('pointerdown')));
    await act(() => document.dispatchEvent(point('pointercancel')));
    expect(document.documentElement.classList.contains('holding')).toBe(true);
    await act(() => document.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [] })));
    expect(document.documentElement.classList.contains('holding')).toBe(false);
  });

  it('runs an item tapped after the finger lifts', async () => {
    const onSelect = vi.fn();
    render(h(Row, { onTap: () => {}, groups: items(onSelect) }), host);
    await act(() => el('row').dispatchEvent(point('pointerdown')));
    await act(() => vi.advanceTimersByTime(HOLD_MENU_MS + 20));
    await act(() => document.dispatchEvent(point('pointerup')));
    await act(() => (document.querySelector('.hold-menu .bar-menu-item') as HTMLElement).click());
    expect(onSelect).toHaveBeenCalledOnce();
  });

  it("still opens after the row is drawn again inside a wrapper, as a month's rows are when their month comes on show", async () => {
    // Seen on the Budget tab: after any change of month no row opened its menu. The neighbouring months' rows are drawn
    // without the swipe wrapper, and gaining it swaps the row's element for a new one.
    function Wrapped({ wrap }: { wrap: boolean }) {
      const ref = useRef<HTMLButtonElement>(null);
      const held = useHoldMenu(ref, wrap ? items() : null, { label: 'Row' });
      const row = h('button', { type: 'button', ref, id: 'row' }, 'Rent');
      return h('div', null, wrap ? h('div', null, row) : row, held);
    }
    await act(() => render(h(Wrapped, { wrap: false }), host));
    const before = el('row');
    await act(() => render(h(Wrapped, { wrap: true }), host));
    expect(el('row')).not.toBe(before);
    await act(() => el('row').dispatchEvent(point('pointerdown')));
    await act(() => vi.advanceTimersByTime(HOLD_MENU_MS + 20));
    expect(menu()).not.toBeNull();
  });

  it('picks nothing when the menu opened under a finger that never slid, and picks once it slides', async () => {
    const onSelect = vi.fn();
    render(h(Row, { onTap: () => {}, groups: items(onSelect) }), host);
    const at = vi
      .spyOn(document, 'elementFromPoint')
      .mockImplementation(() => document.querySelector('.hold-menu .bar-menu-item'));
    const open = async () => {
      await act(() => el('row').dispatchEvent(point('pointerdown')));
      await act(() => vi.advanceTimersByTime(HOLD_MENU_MS + 20));
    };
    await open();
    await act(() => document.dispatchEvent(point('pointermove', 12, 13)));
    await act(() => document.dispatchEvent(point('pointerup', 12, 13)));
    expect(onSelect).not.toHaveBeenCalled();
    expect(menu()).not.toBeNull();
    await open();
    await act(() => document.dispatchEvent(point('pointermove', 10, 40)));
    await act(() => document.dispatchEvent(point('pointerup', 10, 40)));
    expect(onSelect).toHaveBeenCalledOnce();
    at.mockRestore();
  });

  it('keeps the page from scrolling under the open menu after iOS cancels the pointer, until the finger lifts', async () => {
    render(h(Row, { onTap: () => {}, groups: items() }), host);
    const drift = () => {
      const e = new TouchEvent('touchmove', { bubbles: true, cancelable: true });
      el('row').dispatchEvent(e);
      return e.defaultPrevented;
    };
    await act(() => el('row').dispatchEvent(point('pointerdown')));
    await act(() => vi.advanceTimersByTime(HOLD_MENU_MS + 20));
    await act(() => document.dispatchEvent(point('pointercancel')));
    expect(drift()).toBe(true);
    await act(() => document.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [] })));
    expect(drift()).toBe(false);
  });

  it('leaves a row with no menu as it was', async () => {
    render(h(Row, { onTap: () => {}, groups: null }), host);
    await act(() => el('row').dispatchEvent(point('pointerdown')));
    await act(() => vi.advanceTimersByTime(HOLD_MENU_MS + 20));
    expect(menu()).toBeNull();
  });
});

describe('a list that reorders', () => {
  it('opens the menu on the hold, and a drag after it closes the menu and moves the row', async () => {
    const onMove = vi.fn();
    const onTap = vi.fn();
    render(h(List, { onMove, onTap }), host);
    await act(() => el('a').dispatchEvent(point('pointerdown', 10, 10)));
    await act(() => vi.advanceTimersByTime(HOLD_MENU_MS + 20));
    expect(menu()).not.toBeNull();
    // A finger settling on the screen is still holding.
    await act(() => el('a').dispatchEvent(point('pointermove', 10, 18)));
    expect(menu()).not.toBeNull();
    expect(el('a').classList.contains('lifted')).toBe(false);
    await act(() => el('a').dispatchEvent(point('pointermove', 10, 40)));
    expect(menu()).toBeNull();
    expect(el('a').classList.contains('lifted')).toBe(true);
    await act(() => {
      el('a').dispatchEvent(point('pointerup', 10, 40));
      el('a').click();
    });
    expect(onTap).not.toHaveBeenCalled();
  });
});

describe("a transaction's menu", () => {
  const tx = (over: Partial<Transaction>) =>
    ({ id: 't1', cleared: false, reconciled: false, state: 'synced', ...over }) as Transaction;
  const labels = (t: Transaction) => transactionMenu(t, '2026-12-18', () => {})?.map((g) => g.map((i) => i.label));

  it('turns Cleared round, offers Approve only for review, and ends with Delete', () => {
    expect(labels(tx({}))).toEqual([['Mark as Cleared', 'Duplicate'], ['Delete Transaction']]);
    expect(labels(tx({ cleared: true, review: 'imported' }))).toEqual([
      ['Mark as Uncleared', 'Approve', 'Duplicate'],
      ['Delete Transaction'],
    ]);
  });

  it('leaves Cleared to the sheet for a reconciled one, and has no menu while it waits', () => {
    expect(labels(tx({ cleared: true, reconciled: true }))).toEqual([['Duplicate'], ['Delete Transaction']]);
    expect(labels(tx({ state: 'waiting' } as Partial<Transaction>))).toBeUndefined();
  });

  it('sends the changes the desktop menu sends', () => {
    const sent: unknown[] = [];
    const groups = transactionMenu(tx({ review: 'scheduled' }), '2026-12-18', (c) => sent.push(c)) ?? [];
    for (const item of groups.flat()) item.onSelect();
    expect(sent).toEqual([
      { edit: 't1', set: { cleared: true } },
      { approve: 't1' },
      { duplicate: ['t1'], today: '2026-12-18' },
      { remove: 't1' },
    ]);
  });
});
