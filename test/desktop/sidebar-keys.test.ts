import { describe, expect, it } from 'vitest';
import { sideKey } from '../../src/desktop/model/sidebar-keys';

const head = (open: boolean) => ({ kind: 'head', open }) as const;
const account = { kind: 'link', inGroup: true } as const;
const page = { kind: 'link', inGroup: false } as const;

describe("the sidebar's keys", () => {
  it('↑ ↓ Home End move between the rows, and stop at the ends', () => {
    expect(sideKey('ArrowDown', false, false, 2, 5, page)).toEqual({ focus: 3 });
    expect(sideKey('ArrowUp', false, false, 2, 5, page)).toEqual({ focus: 1 });
    expect(sideKey('ArrowDown', false, false, 4, 5, page)).toBeNull();
    expect(sideKey('ArrowUp', false, false, 0, 5, page)).toBeNull();
    expect(sideKey('Home', false, false, 3, 5, account)).toEqual({ focus: 0 });
    expect(sideKey('End', false, false, 1, 5, head(true))).toEqual({ focus: 4 });
  });

  it('→ opens a folded group, then steps into it; ← folds an open one', () => {
    expect(sideKey('ArrowRight', false, false, 1, 5, head(false))).toEqual({ toggle: true });
    expect(sideKey('ArrowRight', false, false, 1, 5, head(true))).toEqual({ focus: 2 });
    expect(sideKey('ArrowLeft', false, false, 1, 5, head(true))).toEqual({ toggle: true });
    expect(sideKey('ArrowLeft', false, false, 1, 5, head(false))).toBeNull();
  });

  it('← on an account goes to its group; a page link leaves ← → to the page (the budget steps the month)', () => {
    expect(sideKey('ArrowLeft', false, false, 3, 5, account)).toEqual({ parent: true });
    expect(sideKey('ArrowLeft', false, false, 0, 5, page)).toBeNull();
    expect(sideKey('ArrowRight', false, false, 0, 5, page)).toBeNull();
  });

  it('right-to-left swaps ← and →', () => {
    expect(sideKey('ArrowLeft', false, true, 1, 5, head(false))).toEqual({ toggle: true });
    expect(sideKey('ArrowRight', false, true, 1, 5, head(true))).toEqual({ toggle: true });
    expect(sideKey('ArrowRight', false, true, 3, 5, account)).toEqual({ parent: true });
  });

  it("Shift+F10 or the menu key opens an account's menu, and only an account's", () => {
    expect(sideKey('F10', true, false, 3, 5, account)).toEqual({ menu: true });
    expect(sideKey('ContextMenu', false, false, 3, 5, account)).toEqual({ menu: true });
    expect(sideKey('F10', true, false, 0, 5, page)).toBeNull();
    expect(sideKey('F10', true, false, 1, 5, head(true))).toBeNull();
    expect(sideKey('ArrowDown', true, false, 1, 5, page)).toBeNull();
  });
});
