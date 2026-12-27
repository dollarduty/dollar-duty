// @vitest-environment happy-dom
// Editing a saved transaction's date into the future left it in the Working Balance without a word. The toast now says
// it counts at once and offers to have it wait for its day, the same on the phone and on desktop.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Change } from '../../src/engine/budget/changes';
import { createSettings } from '../../src/engine/prefs';
import { Notifications } from '../../src/desktop/app/Notifications';
import { DesktopProvider } from '../../src/desktop/data/context';
import { Toast } from '../../src/ui/shell/toast';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';
import { desktopBudget } from '../support/phone';
import { BUDGET } from '../support/fixture';

const TODAY = '2026-10-20';
const AHEAD = '2026-10-29';
const tx = (entityId: string, extra: object = {}) => ({
  entityType: 'transaction',
  entityId,
  accountId: 'CHK',
  date: '2026-10-02',
  amount: -10,
  payeeId: 'P1',
  categoryId: 'C1',
  cleared: 'Uncleared',
  accepted: true,
  ...extra,
});
const ENTITIES: Record<string, unknown>[] = [
  {
    entityType: 'account',
    entityId: 'CHK',
    accountName: 'Checking',
    accountType: 'Checking',
    onBudget: true,
    sortableIndex: 0,
  },
  { entityType: 'masterCategory', entityId: 'M1', name: 'Bills', sortableIndex: 0 },
  { entityType: 'category', entityId: 'C1', masterCategoryId: 'M1', name: 'Rent', sortableIndex: 0 },
  { entityType: 'payee', entityId: 'P1', name: 'Landlord' },
  tx('T1'),
  tx('CHECK', { checkNumber: '101' }),
  tx('CLEARED', { cleared: 'Cleared' }),
  tx('IMPORTED', { accepted: false, source: 'Imported' }),
  tx('LATER', { date: '2026-10-25' }),
];

let host: HTMLElement | undefined;
afterEach(async () => {
  if (host) await act(() => render(null, host!));
  host?.remove();
  host = undefined;
  vi.useRealTimers();
});

async function open(view: 'phone' | 'desktop') {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 20, 12) });
  const origin = new Origin(desktopBudget(ENTITIES));
  origin.now = Date.now();
  const budget = createBudget(origin.tab());
  budget.open(BUDGET);
  await budget.sync();
  origin.online = false;
  host = document.body.appendChild(document.createElement('div'));
  const el = view === 'phone' ? createElement(Toast, { budgets: budget, open: budget.opened() }) : DESKTOP(budget);
  await act(() => render(el, host!));
  const change = (c: Change) => act(() => void budget.change(c));
  const button = (text: string) => [...host!.querySelectorAll('button')].filter((b) => b.textContent === text).at(-1);
  return {
    budget,
    change,
    button,
    redate: (id: string, date = AHEAD) => change({ edit: id, set: { date } }),
    account: () => budget.view().accounts[0],
  };
}
const DESKTOP = (budget: ReturnType<typeof createBudget>) =>
  createElement(
    DesktopProvider,
    {
      budgets: budget,
      device: { settings: createSettings(localStorage, { prefix: 't.', defaultAppKey: 'key' }) },
    } as never,
    createElement(Notifications),
  );

describe.each(['phone', 'desktop'] as const)('on %s, a date edited ahead', (view) => {
  it('says it counts now, and Schedule has it wait: out of the balance until then', async () => {
    const s = await open(view);
    const before = s.account().balance;
    await s.redate('T1');
    expect(host!.textContent).toContain('Changes your balances now.');
    expect(s.button('Undo')).toBeTruthy();
    expect(s.account().balance).toBe(before);
    await act(() => s.button('Schedule')!.click());
    expect(s.account().balance).toBe(before + 10);
    expect(s.account().transactions.some((t) => t.id === 'T1')).toBe(false);
    expect(host!.textContent).toContain('Moved to scheduled transactions');
  });

  it('says a check number is lost', async () => {
    const s = await open(view);
    await s.redate('CHECK');
    expect(host!.textContent).toContain('can’t keep its check number');
  });

  it.each([
    ['one that has cleared', 'CLEARED', AHEAD],
    ['an import', 'IMPORTED', AHEAD],
    ['one already ahead', 'LATER', AHEAD],
    ['one dated today', 'T1', TODAY],
  ])('offers nothing for %s', async (_, id, date) => {
    const s = await open(view);
    await s.redate(id, date);
    expect(host!.textContent).toContain('Changes saved');
    expect(s.button('Schedule')).toBeUndefined();
  });
});
