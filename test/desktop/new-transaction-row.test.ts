// @vitest-environment happy-dom
// The desktop register's new transaction row. Escape: the first closes the open cell or its list, the next cancels the
// row (before, the closed editor left the keyboard nowhere, and nothing in the row answered Escape). Save already adds
// the transaction and opens another row on the same date and account. The category list names what each holds.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Device } from '../../src/engine/prefs/device';
import { SITE } from '../../src/engine/prefs/site';
import { AccountPage } from '../../src/desktop/accounts/AccountPage';
import { DesktopProvider } from '../../src/desktop/data/context';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';
import { GROCERIES, sampleBudget } from '../support/sample-budget';

let host: HTMLElement | undefined;

afterEach(async () => {
  if (host) await act(() => render(null, host!));
  host?.remove();
  host = undefined;
  vi.useRealTimers();
});

const frame = () => act(() => new Promise((r) => setTimeout(r, 40)));

async function openRow() {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 20, 12) });
  const origin = new Origin(sampleBudget());
  origin.now = new Date(2026, 9, 20, 12).getTime();
  const budget = createBudget(origin.tab());
  budget.open('/YNAB/Test~D293CE43.ynab4');
  await vi.waitFor(() => expect(budget.view().loaded).toBe(true));
  const device = {
    settings: origin.settings,
    builtInAppKey: false,
    storageKept: () => origin.kept,
    account: origin.account,
    view: origin.view,
    site: SITE,
  } as unknown as Device;
  host = document.body.appendChild(document.createElement('div'));
  await act(() =>
    render(
      createElement(DesktopProvider, {
        budgets: budget,
        device,
        children: createElement(AccountPage, { scheduleEditor: () => null, loanChart: () => null, accountId: 'CHK' }),
      }),
      host!,
    ),
  );
  await click(
    [...document.querySelectorAll<HTMLElement>('button')].find((b) =>
      /add transaction|new transaction/i.test(b.textContent ?? ''),
    )!,
  );
  return { budget };
}

const row = () => document.querySelector<HTMLElement>('[data-new-row]');
const field = (label: string) => document.querySelector<HTMLInputElement>(`[aria-label="${label}"]`);
const button = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.trim() === name)!;

async function click(el: HTMLElement) {
  await act(() => el.click());
  await frame();
}
/** A key on whatever has the keyboard, as a person's would land. */
async function press(key: string) {
  await act(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );
  });
  await frame();
}
async function type(label: string, text: string) {
  const input = field(label)!;
  await act(() => {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
/** Opens a cell of the new row by its editor's name, trying each cell in turn. */
async function open(label: string) {
  for (const td of row()!.querySelectorAll<HTMLElement>(':scope > td[tabindex]')) {
    await click(td);
    if (field(label)) return field(label)!;
  }
  throw new Error(`no ${label} cell`);
}

describe('Escape in the new transaction row', () => {
  it('closes the date field first, then the row', async () => {
    await openRow();
    field('Date')!.focus();
    await press('Escape');
    expect(row()).not.toBeNull();
    expect(field('Date')).toBeNull();
    expect(row()!.contains(document.activeElement)).toBe(true);
    await press('Escape');
    expect(row()).toBeNull();
  });
  for (const label of ['Payee', 'Category']) {
    it(`closes the ${label.toLowerCase()} list first, then the row`, async () => {
      await openRow();
      (await open(label)).focus();
      expect(document.querySelector('[role="listbox"]')).not.toBeNull();
      await press('Escape');
      expect(row()).not.toBeNull();
      expect(document.querySelector('[role="listbox"]')).toBeNull();
      await press('Escape');
      expect(row()).toBeNull();
    });
  }
  it('keeps the keyboard in the row after an option is clicked', async () => {
    await openRow();
    await open('Category');
    await click(
      [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (o) => !o.textContent?.includes('Split Transaction'),
      )!,
    );
    expect(document.querySelector('[role="listbox"]')).toBeNull();
    expect(row()!.contains(document.activeElement)).toBe(true);
    await press('Escape');
    expect(row()).toBeNull();
  });
  it('cancels from the buttons beneath', async () => {
    await openRow();
    button('Save').focus();
    await press('Escape');
    expect(row()).toBeNull();
  });
  it('closes a split line’s cell first, then the row', async () => {
    await openRow();
    await open('Category');
    await click(
      [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) =>
        o.textContent?.includes('Split Transaction'),
      )!,
    );
    await click(row()!.nextElementSibling!.querySelector<HTMLElement>('[data-field="outflow"]')!);
    field('Line outflow')!.focus();
    await press('Escape');
    expect(field('Line outflow')).toBeNull();
    expect(row()).not.toBeNull();
    await press('Escape');
    expect(row()).toBeNull();
  });
});

describe('Save in the new transaction row', () => {
  it('adds, then opens another on the same date and account, in the date', async () => {
    const { budget } = await openRow();
    await type('Date', '10/05/2026');
    await act(() => field('Date')!.blur());
    await open('Category');
    await click(document.querySelector<HTMLElement>('[role="option"]:not(:first-child)')!);
    await open('Outflow');
    await type('Outflow', '12');
    const before = budget.view().history.length;
    await act(() => field('Outflow')!.blur());
    await click(button('Save'));
    expect(budget.view().history.length).toBe(before + 1);
    expect(field('Date')!.value).toContain('05');
    expect(field('Outflow')).toBeNull();
  });
  it('keeps the row as it is when it can’t be saved', async () => {
    const { budget } = await openRow();
    const before = budget.view().history.length;
    await click(button('Save'));
    expect(budget.view().history.length).toBe(before);
    expect(row()).not.toBeNull();
  });
});

describe('the new row’s category list', () => {
  const groceries = async () => {
    await open('Category');
    const name = budget!.view().categories.find((c) => c.id === GROCERIES)!.name;
    return {
      name,
      option: [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (o) => o.querySelector('.dd-catpick-name')?.textContent === name,
      )!,
    };
  };
  let budget: Awaited<ReturnType<typeof openRow>>['budget'] | undefined;

  it('shows each category’s Available in the month of the date, after its name, and writes only the name', async () => {
    ({ budget } = await openRow());
    await type('Date', '08/10/2026');
    await act(() => field('Date')!.blur());
    const view = budget.view();
    const held = (month: string) =>
      view.currency.format(view.months.find((m) => m.month === month)!.categories[GROCERIES][2]);
    expect(held('2026-08')).not.toBe(held('2026-10'));
    const { name, option } = await groceries();
    expect(option.textContent).toBe(name + held('2026-08'));
    await click(option);
    expect(row()!.textContent).toContain(name);
    expect(row()!.textContent).not.toContain(held('2026-08'));
  });
  it('falls back to this month, gives income no amount, and filters by name alone', async () => {
    ({ budget } = await openRow());
    await type('Date', '01/10/2020');
    await act(() => field('Date')!.blur());
    const view = budget.view();
    const now = view.currency.format(view.months.find((m) => m.month === '2026-10')!.categories[GROCERIES][2]);
    const { name, option } = await groceries();
    expect(option.textContent).toBe(name + now);
    const income = [...document.querySelectorAll<HTMLElement>('[role="option"]')].filter((o) =>
      /^Income/.test(o.textContent ?? ''),
    );
    expect(income.length).toBeGreaterThan(0);
    for (const o of income) expect(o.querySelector('.money')).toBeNull();
    await type('Category', now);
    expect([...document.querySelectorAll('.dd-catpick-name')]).toHaveLength(0);
  });
});
