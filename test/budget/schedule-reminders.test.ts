// @vitest-environment happy-dom
// Schedules that only remind (budget/view/reminders.ts), through the budgets the screens use: brought over from Actual, kept in
// each device's own schedules file and never in YNAB 4's, left due on their day, and entered or skipped by the person.
// A budget with no such file enters its schedules as before.
import { importSource } from '../../src/engine/import';
import '../support/dom';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ValidatingIO } from '../../harness/validator';
import { DesktopProvider } from '../../src/desktop/data/context';
import { ScheduleEditor } from '../../src/desktop/schedules/ScheduleEditor';
import type { AgentContext } from '../../src/engine/agent';
import { upcoming } from '../../src/engine/agent/reports';
import { REMINDER_WORDS } from '../../src/engine/budget/view';
import type { Device } from '../../src/engine/prefs/device';
import { SITE } from '../../src/engine/prefs/site';
import { type ActualBudget, type ActualSchedule, actualToNynab } from '../../src/engine/import';
import { MemoryIO, openFolder, entriesFileName } from '../../src/engine/sync';
import { BudgetProvider, DeviceProvider, OpenBudgetProvider } from '../../src/ui/context';
import { installIos } from '../../src/ui/kit';
import { TransactionSheet } from '../../src/ui/sheets/entry/add-transaction';
import { type Budget, createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';
import { act, render } from '../support/render';

installIos();
const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };
const TODAY = '2026-12-22';
const noon = (day: string) => new Date(`${day}T12:00:00`).getTime();

const schedule = (id: string, more: Partial<ActualSchedule> = {}): ActualSchedule => ({
  id,
  name: id,
  nextDate: TODAY,
  accountId: 'Bank',
  payeeId: id,
  transferAccountId: null,
  amount: -4000,
  amountKind: 'isbetween',
  date: { frequency: 'monthly', start: TODAY },
  dateExact: false,
  posts: false,
  categoryId: 'food',
  memo: '',
  hasSplits: false,
  ...more,
});

/** Bank holds 5,000.00. Hardware (40.00) only reminds, Rent (1,200.00) is entered by Actual itself; both are due today. */
const actual = (
  schedules = [schedule('Hardware'), schedule('Rent', { posts: true, amount: -120000, amountKind: 'is' })],
): ActualBudget =>
  ({
    name: 'Small',
    preferences: {
      budgetType: 'envelope',
      currencyCode: 'USD',
      numberFormat: null,
      dateFormat: null,
      hideFraction: false,
    },
    accounts: [{ id: 'Bank', name: 'Bank', offBudget: false, closed: false, sortOrder: null, lastReconciled: null }],
    categoryGroups: [
      { id: 'g', name: 'Daily', isIncome: false, hidden: false, sortOrder: 1 },
      { id: 'i', name: 'Income', isIncome: true, hidden: false, sortOrder: 1 },
    ],
    categories: [
      { id: 'food', groupId: 'g', name: 'Food', isIncome: false, hidden: false, sortOrder: 1 },
      { id: 'pay', groupId: 'i', name: 'Pay', isIncome: true, hidden: false, sortOrder: 1 },
    ],
    payees: [
      { id: 'Hardware', name: 'Hardware' },
      { id: 'Rent', name: 'Rent' },
    ],
    transactions: [
      {
        id: 'p',
        accountId: 'Bank',
        amount: 500000,
        date: '2026-12-03',
        payeeId: null,
        categoryId: 'pay',
        memo: '',
        cleared: true,
        reconciled: false,
        startingBalance: false,
        transferId: null,
        transferAccountId: null,
        importedId: null,
        importedPayee: null,
        scheduleId: null,
        isSplit: false,
        splits: [],
      },
    ],
    budgeted: [],
    buffered: [],
    firstMonth: '2026-11',
    notes: {},
    schedules,
    unread: { rules: 0, templates: 0, payeeLocations: 0 },
  }) as ActualBudget;

/** A folder whose schedules files can be made unreadable. */
class Folder extends MemoryIO {
  unreadable = false;
  override async read(path: string) {
    if (this.unreadable && path.includes('dollar-duty.schedules.')) throw new Error('Dropbox failed');
    return super.read(path);
  }
}

function device(store: MemoryIO, day = TODAY) {
  const io = new ValidatingIO(store, { shapes: null, unverified: 'collect', may: { create: true, schedules: true } });
  const origin = new Origin(store);
  origin.now = noon(day);
  return { origin, budget: createBudget(origin.tab(io)) };
}
async function imported(src = actual(), store = new Folder()) {
  const first = device(store);
  const path = await first.budget.importBudget(
    importSource({ name: 'Small', budget: actualToNynab(src, TODAY), formats: FORMATS }),
  );
  await first.budget.open(path);
  return { store, path, ...first };
}
const balance = (b: Budget) => b.view().accounts.find((a) => a.name === 'Bank')?.balance;
const find = (b: Budget, payee: string) => {
  const s = b.view().scheduled.find((x) => x.payee === payee);
  if (!s) throw new Error(`no schedule ${payee}`);
  return s;
};
const entered = (b: Budget) =>
  [...b.view().unsent, ...b.view().activity].filter((t) => t.payee === 'Hardware').map((t) => [t.date, t.amount]);

describe('a budget from Actual', () => {
  it('leaves one that only reminds due, and enters one Actual enters by itself', async () => {
    const { budget } = await imported();
    expect(balance(budget)).toBe(3800);
    expect(find(budget, 'Hardware')).toMatchObject({ date: TODAY, remind: true });
    expect(find(budget, 'Rent').date).toBe('2027-01-22');
    expect(find(budget, 'Rent').remind).toBeUndefined();
    expect(budget.view().scheduleReminders).toBe(true);
  });

  it('keeps one missed due from the day it was missed, however long it waits', async () => {
    const { budget, origin } = await imported(
      actual([
        schedule('Hardware', { nextDate: '2026-12-10', date: { frequency: 'monthly', start: '2026-01-10' } }),
        schedule('Rent', { nextDate: '2026-12-15', date: '2026-12-15' }),
      ]),
    );
    expect(find(budget, 'Hardware').date).toBe('2026-12-10');
    expect(find(budget, 'Rent')).toMatchObject({ date: '2026-12-15', frequency: 'Once' });
    origin.now = noon('2027-02-20');
    await budget.sync();
    expect(find(budget, 'Hardware').date).toBe('2026-12-10');
    expect(balance(budget)).toBe(5000);
  });

  it('is entered for what it came to, or skipped, and moves to its next date; Undo brings it back', async () => {
    const { budget } = await imported();
    const { id } = find(budget, 'Hardware');
    budget.change({ enterSchedule: id, today: TODAY, amount: -52.5 });
    expect(entered(budget)).toEqual([[TODAY, -52.5]]);
    expect(balance(budget)).toBe(3747.5);
    expect(find(budget, 'Hardware')).toMatchObject({ date: '2027-01-22', amount: -40, remind: true });
    budget.undoOrRedo(budget.view().history[0].id);
    expect(entered(budget)).toEqual([]);
    expect(find(budget, 'Hardware').date).toBe(TODAY);
    budget.change({ skipSchedule: id });
    expect(find(budget, 'Hardware').date).toBe('2027-01-22');
    expect(balance(budget)).toBe(3800);
  });

  it('is entered on its day once the person sets it to be, and only reminds once set back', async () => {
    const { budget, origin } = await imported();
    const { id } = find(budget, 'Hardware');
    await budget.opened().setScheduleReminder(id, false);
    expect(find(budget, 'Hardware').remind).toBeUndefined();
    await budget.sync();
    expect(entered(budget)).toEqual([[TODAY, -40]]);
    expect(budget.view().scheduleReminders).toBe(true);
    await budget.opened().setScheduleReminder(id, true);
    origin.now = noon('2027-01-23');
    await budget.sync();
    expect(entered(budget)).toEqual([[TODAY, -40]]);
  });

  it('reaches another device, writing only this device’s schedules file, and YNAB4 finds an ordinary schedule', async () => {
    const { store, path, budget } = await imported();
    await budget.sync();
    const other = device(store);
    await other.budget.open(path);
    expect(find(other.budget, 'Hardware')).toMatchObject({ date: TODAY, remind: true });
    expect(balance(other.budget)).toBe(3800);
    const before = store.snapshot();
    await other.budget.opened().setScheduleReminder(find(other.budget, 'Hardware').id, false);
    const after = store.snapshot();
    const wrote = [...new Set([...before.keys(), ...after.keys()])].filter((f) => before.get(f) !== after.get(f));
    expect(wrote).toHaveLength(1);
    expect(wrote[0]).toMatch(/\/dollar-duty\.schedules\.[^/]+\.json$/);
    const desktop = await openFolder(store, path, { as: 'desktop' });
    const theirs = [...desktop.entities.values()].filter(
      (e) => e.entityType === 'scheduledTransaction' && !e.isTombstone,
    );
    expect(theirs.map((e) => [e.date, e.frequency]).sort()).toEqual([
      ['2026-12-22', 'Monthly'],
      ['2027-01-22', 'Monthly'],
    ]);
    expect(JSON.stringify([...desktop.entities.values()])).not.toContain('remind');
  });

  it('is listed as still to pay in the command line’s upcoming bills, though its day is past', async () => {
    const { budget } = await imported(
      actual([
        schedule('Hardware', { nextDate: '2026-12-10', date: { frequency: 'monthly', start: '2026-01-10' } }),
        schedule('Rent', { posts: true }),
      ]),
    );
    const { scheduled, summary } = upcoming({ budget: budget.opened() } as unknown as AgentContext);
    expect(scheduled.map((s) => [s.payee, s.nextDate, s.remind ?? false])).toEqual([
      ['Hardware', '2026-12-10', true],
      ['Rent', '2027-01-22', false],
    ]);
    expect(summary).toMatch(/2026-12-10 Hardware .*due, a reminder: not entered yet/);
  });

  it('offers the choice even when every schedule is entered by itself', async () => {
    const { budget } = await imported(actual([schedule('Rent', { posts: true })]));
    expect(budget.view().scheduleReminders).toBe(true);
  });
});

describe('when the schedules file can’t be read', () => {
  it('a device that never read it enters nothing until it has', async () => {
    const { store, path, budget } = await imported(
      actual([
        schedule('Hardware'),
        schedule('Rent', { nextDate: '2026-12-23', date: { frequency: 'monthly', start: '2026-12-23' }, posts: true }),
      ]),
    );
    await budget.sync();
    const other = device(store, '2026-12-23');
    store.unreadable = true;
    await other.budget.open(path);
    expect(other.budget.view().loaded).toBe(true);
    expect(balance(other.budget)).toBe(5000);
    store.unreadable = false;
    await other.budget.sync();
    expect(balance(other.budget)).toBe(4960);
    expect(entered(other.budget)).toEqual([]);
  });

  it('a device that has read it goes by what it knew', async () => {
    const { store, budget, origin } = await imported();
    store.unreadable = true;
    origin.now = noon('2027-01-22');
    await budget.sync();
    expect(balance(budget)).toBe(2600);
    expect(entered(budget)).toEqual([]);
  });

  it('one a later version wrote stops entering, and says why', async () => {
    const { store, path, budget, origin } = await imported();
    await store.write(
      `${path}/${entriesFileName('schedules', 'LATER')}`,
      JSON.stringify({ version: 99, schedules: {} }),
    );
    origin.now = noon('2027-01-22');
    await budget.sync();
    expect(balance(budget)).toBe(3800);
    expect(JSON.stringify(budget.view().status)).toContain('later version');
  });
});

describe('a budget not from Actual', () => {
  it('has no schedules file, offers no choice, and enters what is due as before', async () => {
    const store = new Folder();
    const { budget } = device(store);
    const { from: _from, ...plan } = actualToNynab(actual([]), TODAY);
    const path = await budget.importBudget(
      importSource({ name: 'Plain', budget: { ...plan, from: undefined }, formats: FORMATS }),
    );
    await budget.open(path);
    const accountId = budget.view().accounts[0].id;
    const start = balance(budget) ?? 0;
    budget.change({
      addSchedule: {
        accountId,
        transferAccountId: null,
        date: TODAY,
        amount: -40,
        payee: { id: null, name: 'Hardware' },
        categoryId: null,
        memo: '',
        flag: null,
        frequency: 'Monthly',
      },
    });
    await budget.sync();
    expect(balance(budget)).toBe(start - 40);
    expect(budget.view().scheduleReminders).toBe(false);
    expect([...store.snapshot().keys()].filter((f) => f.includes('dollar-duty.schedules'))).toEqual([]);
  });
});

describe('on the screens', () => {
  let host: HTMLElement | undefined;
  afterEach(async () => {
    if (host) await act(() => render(null, host as HTMLElement));
    host?.remove();
  });
  const show = async (view: 'desktop' | 'phone', { origin, budget }: { origin: Origin; budget: Budget }) => {
    const device = {
      settings: origin.settings,
      builtInAppKey: false,
      storageKept: () => true,
      account: origin.account,
      view: origin.view,
      site: SITE,
    } as unknown as Device;
    const s = find(budget, 'Hardware');
    const at = document.body.appendChild(document.createElement('div'));
    host = at;
    const onClose = () => {};
    await act(() =>
      render(
        view === 'desktop'
          ? createElement(
              DesktopProvider,
              { budgets: budget, device } as never,
              createElement(ScheduleEditor, { schedule: s, onClose }),
            )
          : createElement(
              DeviceProvider,
              { value: device },
              createElement(
                BudgetProvider,
                { value: budget },
                createElement(
                  OpenBudgetProvider,
                  { value: budget.opened() },
                  createElement(TransactionSheet, { editing: s, onClose }),
                ),
              ),
            ),
        at,
      ),
    );
  };
  const toggle = () =>
    [...document.querySelectorAll('label')]
      .find((l) => l.textContent?.includes(REMINDER_WORDS.title))
      ?.querySelector('input');
  const press = (words: string) =>
    act(async () =>
      [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === words)?.click(),
    );

  it('desktop turns it on with Save, asking nothing about a category it never had', async () => {
    const made = await imported(actual([schedule('Hardware', { categoryId: null })]));
    await show('desktop', made);
    expect(toggle()?.checked).toBe(false);
    await act(async () => toggle()?.click());
    expect(find(made.budget, 'Hardware').remind).toBe(true);
    await press('Save');
    await vi.waitFor(() => expect(find(made.budget, 'Hardware').remind).toBeUndefined());
  });

  it('desktop enters a reminder from its editor', async () => {
    const made = await imported();
    await show('desktop', made);
    await press('Enter now');
    expect(entered(made.budget)).toEqual([[TODAY, -40]]);
  });

  it('the phone turns it on at once, and puts it back when that can’t be saved', async () => {
    const made = await imported();
    await show('phone', made);
    expect(toggle()?.checked).toBe(false);
    made.origin.online = false;
    await act(async () => toggle()?.click());
    await vi.waitFor(() => expect(toggle()?.checked).toBe(false));
    expect(document.body.textContent).toContain('needs a connection');
    made.origin.online = true;
    await act(async () => toggle()?.click());
    await vi.waitFor(() => expect(find(made.budget, 'Hardware').remind).toBeUndefined());
  });

  it('neither offers it in a budget without the choice', async () => {
    const made = await imported();
    const view = made.budget.opened().view;
    const plain = { ...view(), scheduleReminders: false };
    vi.spyOn(made.budget.opened(), 'view').mockReturnValue(plain);
    await show('phone', made);
    expect(document.body.textContent).toContain('Repeat');
    expect(toggle()).toBeUndefined();
  });
});
