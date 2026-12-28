// The New / Edit Transaction sheet on a page, and a person's hands on it: each method is what a tap or a typed key
// does, and `save` gives back the change the sheet then hands to the app.
import { act, render } from './render';
import { vi } from 'vitest';
import type { Change } from '../../src/engine/budget/changes';
import type { Saved } from '../../src/engine/budget/session';
import type { Transaction } from '../../src/engine/budget/model';
import { EntrySheet } from '../../src/ui/sheets/entry/entry';
import type { FlagNaming } from '../../src/ui/sheets/entry/flag-names-page';
import { withBudget } from './provider';

type Lists = Parameters<typeof EntrySheet>[0]['lists'];

export async function openEntry(
  lists: Lists,
  options: {
    editing?: Transaction;
    accountId?: string;
    startDate?: string;
    onSave?: (c: Change) => Saved;
    flags?: FlagNaming;
  } = {},
) {
  const host = document.body.appendChild(document.createElement('div'));
  const saved: Change[] = [];
  await act(() =>
    render(
      withBudget(
        <EntrySheet
          lists={lists}
          editing={options.editing ?? null}
          accountId={options.accountId ?? null}
          startDate={options.startDate}
          flags={options.flags}
          onSave={(c) => {
            saved.push(c);
            return options.onSave?.(c) ?? { saved: true };
          }}
          onClose={() => {}}
        />,
      ),
      host,
    ),
  );

  const all = (selector: string) => [...host.querySelectorAll<HTMLElement>(selector)];
  const one = (selector: string) => {
    const el = host.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(`nothing matches ${selector}`);
    return el;
  };
  const tap = (el: Element) => act(() => (el as HTMLElement).click());
  /** The row (or button) of the page on show whose text starts with `text`. */
  const rowWith = (text: string) => {
    const page = all('ios-page').pop()!;
    const row = [...page.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.trim().startsWith(text));
    if (!row) throw new Error(`no row starting "${text}" on ${page.getAttribute('heading')}`);
    return row;
  };
  const choose = (select: HTMLSelectElement, value: string) =>
    act(() => {
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
  /** Taps a row that pushes a page, picks `label` there, and waits for the page to be gone again. */
  async function pick(row: string, label: string) {
    await tap(rowWith(row));
    await tap(rowWith(label));
    await leftPage();
  }
  /** Waits for the page the sheet went back from to be gone. */
  const leftPage = () =>
    vi.waitFor(() => {
      if (all('ios-page').length !== 1) throw new Error('the page is still on show');
    });

  return {
    host,
    saved,
    /** The amount replaced by one typed on the pad, as digits filling from the right ("1250" is 12.50). */
    async amount(digits: string) {
      await tap(one('.big-amount'));
      // The pad has no clear key: delete back out as many times as the amount shows characters.
      for (let left = one('.big-amount').textContent?.length ?? 0; left > 0; left--)
        await tap(one('.keys button[aria-label="back"]'));
      for (const d of digits) await tap(one(`.keys button[aria-label="${d}"]`));
      await tap(one('.key.done'));
    },
    /** Keys on the pad, one tap each ("5", "+", "−", "×", "÷", "=", "back"), with the pad left open. */
    async keys(...keys: string[]) {
      await tap(one('.big-amount'));
      for (const k of keys) await tap(one(`.keys button[aria-label="${k}"]`));
    },
    /** The transaction type shown, and the ones the menu offers. */
    kindShown: () => (one('select[aria-label="Transaction type"]') as HTMLSelectElement).value,
    kindsOffered: () =>
      [...(one('select[aria-label="Transaction type"]') as HTMLSelectElement).options].map((o) => o.value),
    kindLocked: () => (one('select[aria-label="Transaction type"]') as HTMLSelectElement).disabled,
    /** Opens the Payee page and reads its payees under their section headings. */
    async payeeSections() {
      await tap(rowWith('Payee'));
      return [...all('ios-page').pop()!.querySelectorAll('section.ios-section')]
        .map(
          (section) =>
            [
              section.querySelector('.ios-section-header')?.textContent ?? '',
              [...section.querySelectorAll('.ios-row-label')].map((n) => n.textContent!),
            ] as const,
        )
        .filter(([heading]) => heading !== 'Payments and Transfers');
    },
    /** Opens the Payee page and says whether it offers "Transfer Between Accounts". */
    async transferOffered() {
      await tap(rowWith('Payee'));
      return all('ios-page').pop()!.textContent!.includes('Transfer Between Accounts');
    },
    /** Goes back one page, as the back button does. */
    back: () => act(() => (one('ios-nav-stack') as unknown as { pop(): void }).pop()),
    /** The rows that push a page, tapped. */
    push: (row: string) => tap(rowWith(row)),
    tapAmount: () => tap(one('.big-amount')),
    /** The amount as the big figure shows it ("12.50×3" while a sum is being typed, "37.50" once settled). */
    amountShown: () => one('.big-amount .digits').textContent,
    tapDate: () => tap(rowWith('Date')),
    pages: () => all('ios-page').length,
    async memo(text: string) {
      const input = one('input[aria-label="Memo"]') as HTMLInputElement;
      await act(() => {
        input.value = text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    },
    cleared: (on: boolean) =>
      act(() => {
        // A tap, as React hears a checkbox: by its click, not a change event.
        const box = one('input[role="switch"]') as HTMLInputElement;
        if (box.checked !== on) box.click();
      }),
    flag: (name: string) => tap(one(`input[name="flag"][aria-label="${name || 'No flag'}"]`)),
    kind: (kind: 'out' | 'in' | 'transfer') =>
      choose(one('select[aria-label="Transaction type"]') as HTMLSelectElement, kind),
    /** Opens the calendar from the Date row and taps a day of the month shown. */
    async date(iso: string) {
      await tap(rowWith('Date'));
      const [y, m, d] = iso.split('-').map(Number);
      const label = new Intl.DateTimeFormat('en-US', { dateStyle: 'full' }).format(new Date(y, m - 1, d));
      await tap(one(`.cal-day[aria-label="${label}"]`));
    },
    /** With the calendar open: rolls its month and year wheels to `year` and `month` ("March"), then closes them again. */
    async rollTo(year: number, month: string) {
      await tap(one('.cal-title'));
      await tap([...all('.cal-wheel[aria-label="Year"] [role="option"]')].find((o) => o.textContent === String(year))!);
      await tap([...all('.cal-wheel[aria-label="Month"] [role="option"]')].find((o) => o.textContent === month)!);
      await tap(one('.cal-title'));
    },
    /** The choices the Repeat row offers, as the person reads them. */
    repeatOffered: () =>
      [...(one('select[aria-label="Repeat"]') as HTMLSelectElement).options].map((o) => o.textContent),
    /** Taps the month and year heading, which opens (or closes) the wheels. */
    openWheels: () => tap(one('.cal-title')),
    /** The month and year the open wheels have chosen. */
    wheelsOn: () => ({
      month: one('.cal-wheel[aria-label="Month"] [aria-selected="true"]').textContent,
      year: one('.cal-wheel[aria-label="Year"] [aria-selected="true"]').textContent,
    }),
    /** The month and year the calendar heads its grid with, and whether the wheels are open. */
    calendarShown: () => ({ title: one('.cal-title').textContent, wheels: host.querySelector('.cal-wheels') !== null }),
    /** Taps a day of the month the calendar shows. */
    day(iso: string) {
      const [y, m, d] = iso.split('-').map(Number);
      return tap(
        one(
          `.cal-day[aria-label="${new Intl.DateTimeFormat('en-US', { dateStyle: 'full' }).format(new Date(y, m - 1, d))}"]`,
        ),
      );
    },
    payee: (name: string) => pick('Payee', name),
    /** Types a name no payee has and taps "Create … Payee". */
    async newPayee(name: string) {
      await tap(rowWith('Payee'));
      const search = one('input[type="search"], .ios-search input') as HTMLInputElement;
      await act(() => {
        search.value = name;
        search.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await tap([...all('ios-page').pop()!.querySelectorAll('button')].find((b) => b.textContent?.includes('Create'))!);
      await leftPage();
    },
    transferBetweenAccounts: async () => {
      await tap(rowWith('Payee'));
      await tap(rowWith('Transfer Between Accounts'));
      await leftPage();
    },
    category: (name: string) => pick('Category', name),
    account: (name: string) => pick('Account', name),
    from: (name: string) => pick('From', name),
    to: (name: string) => pick('To', name),
    /** The rows of the form with their values, e.g. { Payee: 'Shop', Category: 'Food' }. */
    rows: () =>
      Object.fromEntries(
        all('.ios-group > button.ios-row, .ios-group > .ios-row').map((r) => [
          r.querySelector('.ios-row-label')?.textContent ?? '',
          r.querySelector('.ios-row-value')?.textContent ?? '',
        ]),
      ),
    /** Whether the number pad is up, and whether the calendar is open. */
    state: () => ({
      pad: one('ios-page').classList.contains('with-pad'),
      calendar: host.querySelector('.ios-expand.open') !== null,
    }),
    saveEnabled: () => !(one('button[aria-label="Save"]') as HTMLButtonElement).disabled,
    /** The reason line Save showed when the phone refused it, or '' when there is none. */
    saveError: () => host.querySelector('.entry-save-error')?.textContent ?? '',
    /** Taps Save and gives the change the app was handed. With no category, or a reconciled change, Save asks first; `ask` leaves the question open, else it is saved as it is. */
    async save({ ask = false } = {}) {
      const before = saved.length;
      await tap(one('button[aria-label="Save"]'));
      const anyway = [...host.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Save Without Category' || b.textContent?.trim() === 'Save Anyway',
      );
      if (anyway && !ask) await tap(anyway as HTMLElement);
      return saved.length > before ? saved[saved.length - 1] : undefined;
    },
    /** Whether Save is asking about the missing category. */
    asksForCategory: () => host.querySelector('[role="alertdialog"][aria-label="Save Without Category"]') !== null,
    /** Whether Save is asking about a change to a reconciled transaction. */
    asksForReconciled: () => host.querySelector('[role="alertdialog"][aria-label="Save Anyway"]') !== null,
    async close() {
      await act(() => render(null, host));
      host.remove();
    },
  };
}
