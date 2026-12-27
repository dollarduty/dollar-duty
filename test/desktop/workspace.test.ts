// The desktop's workspace (2026-11-19, from an Overleaf review): counts on the controls that deal with them, the
// sidebar's draggable edge, and the menu bar. The counts must agree with the lists their buttons open; the edge must
// move the right way in right-to-left; every menu item must be a command the bar runs.
import { describe, expect, test } from 'vitest';
import type { Month } from '../../src/engine/budget/model';
import { currencyOf } from '../../src/engine/core/currency';
import {
  attentionByAccount,
  attentionLabel,
  countByAccount,
  NEEDS_CATEGORY,
  overspentCount,
  TO_APPROVE,
} from '../../src/desktop/model/attention';
import {
  clampWidth,
  dragWidth,
  keyWidth,
  SIDEBAR_FOLD,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
  SIDEBAR_STEP,
  storedWidth,
} from '../../src/desktop/model/sidebar-width';
import { accountItems, keyLabel, shortcuts } from '../../src/desktop/model/menubar';
import { parseSearch } from '../../src/engine/budget/view/search';

const usd = currencyOf('en_US', 'USD', 'en_US');

const month = (m: string, categories: Month['categories']): Month => ({
  month: m,
  notBudgetedLastMonth: 0,
  overspentLastMonth: 0,
  income: 0,
  budgeted: 0,
  outflows: 0,
  remaining: 0,
  availableToBudget: 0,
  categories,
  note: '',
  notes: {},
  waiting: [],
  hasData: false,
  scheduled: {},
  upcoming: {},
});

describe('the Overspent count', () => {
  const oct = month('2026-10', { food: [0, -50, -50, 'cash'], rent: [0, 0, 10], fun: [0, 0, 0] });
  const nov = month('2026-11', { food: [60, -10, 0], rent: [0, -20, -10, 'cash'], fun: [0, -0.001, -0.001] });

  test('counts each category overspent in any month shown once', () => {
    expect(overspentCount([oct, nov], ['food', 'rent', 'fun'], usd)).toBe(2);
    expect(overspentCount([nov], ['food', 'rent', 'fun'], usd)).toBe(1);
  });

  test('a balance that rounds to zero is not overspent, as the filter reads it', () => {
    expect(overspentCount([nov], ['fun'], usd)).toBe(0);
  });

  test('only the categories asked about, and one missing from a month is at zero', () => {
    expect(overspentCount([oct], ['rent', 'gone'], usd)).toBe(0);
  });
});

describe('the register counts', () => {
  test('per account, a transaction found by both searches counted once', () => {
    const approve = [
      { id: 't1', accountId: 'a' },
      { id: 't2', accountId: 'b' },
    ];
    const category = [
      { id: 't1', accountId: 'a' },
      { id: 't3', accountId: 'a' },
    ];
    expect(attentionByAccount(approve, category)).toEqual(
      new Map([
        ['a', 2],
        ['b', 1],
      ]),
    );
    expect(countByAccount([])).toEqual(new Map());
  });

  test('the words agree in number', () => {
    expect(attentionLabel('approve', 1)).toBe('1 to approve');
    expect(attentionLabel('category', 1)).toBe('1 needs a category');
    expect(attentionLabel('category', 3)).toBe('3 need a category');
  });

  test('the buttons search with terms the register search understands', () => {
    const ctx = { decimalComma: false } as Parameters<typeof parseSearch>[1];
    expect(parseSearch(TO_APPROVE, ctx)).toHaveLength(1);
    expect(parseSearch(NEEDS_CATEGORY, ctx)).toHaveLength(1);
  });
});

describe('the sidebar edge', () => {
  test('drags wider and narrower within its bounds, and folds when dragged past the fold', () => {
    expect(dragWidth(240, 240, 300, false)).toBe(300);
    expect(dragWidth(240, 240, 1000, false)).toBe(SIDEBAR_MAX);
    expect(dragWidth(240, 240, 180, false)).toBe(SIDEBAR_MIN);
    expect(dragWidth(240, 240, 240 - (240 - SIDEBAR_FOLD) - 1, false)).toBe('fold');
  });

  test('in right-to-left the sidebar is on the right, so it grows as the pointer moves left', () => {
    expect(dragWidth(240, 1000, 940, true)).toBe(300);
    expect(dragWidth(240, 1000, 1060, true)).toBe(SIDEBAR_MIN);
    expect(dragWidth(240, 1000, 1200, true)).toBe('fold');
  });

  test('keys move it a step, mirrored in right-to-left; Home, End and Enter', () => {
    expect(keyWidth(300, 'ArrowRight', false)).toBe(300 + SIDEBAR_STEP);
    expect(keyWidth(300, 'ArrowLeft', false)).toBe(300 - SIDEBAR_STEP);
    expect(keyWidth(300, 'ArrowLeft', true)).toBe(300 + SIDEBAR_STEP);
    expect(keyWidth(SIDEBAR_MAX, 'ArrowRight', false)).toBe(SIDEBAR_MAX);
    expect(keyWidth(300, 'Home', false)).toBe(SIDEBAR_MIN);
    expect(keyWidth(300, 'End', false)).toBe(SIDEBAR_MAX);
    expect(keyWidth(300, 'Enter', false)).toBe('reset');
    expect(keyWidth(300, 'a', false)).toBeNull();
  });

  test('a kept width is read back within bounds; anything else is the default', () => {
    expect(storedWidth('300')).toBe(300);
    expect(storedWidth('9999')).toBe(SIDEBAR_MAX);
    expect(storedWidth('')).toBeNull();
    expect(storedWidth(null)).toBeNull();
    expect(storedWidth('wide')).toBeNull();
    expect(clampWidth(300.6)).toBe(301);
  });
});

describe('the account’s menu', () => {
  const items = accountItems({ amountsHidden: false }).filter((i) => typeof i === 'object');
  const names = items.map((i) => ('name' in i ? i.name : ''));

  test('holds what belongs to the person and device, Settings first and signing out last', () => {
    expect(names).toEqual(['settings', 'export', 'amounts', 'phone', 'signout']);
  });

  test('keys are spelt for the platform', () => {
    expect(keyLabel('Z', false, true)).toBe('Ctrl+Shift+Z');
    expect(keyLabel('[', true)).toBe('⌘[');
    expect(shortcuts(false).every((s) => !s.keys.includes('⌘'))).toBe(true);
  });

  test('Keyboard shortcuts no longer offers a menu bar key', () => {
    expect(shortcuts(true).some((s) => s.keys === 'F10')).toBe(false);
  });
});
