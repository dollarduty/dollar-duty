// How each payee's category is filled in (always one, last used, or never), through the budgets the screens use: brought
// over from new YNAB, kept in each device's own payees file and never in YNAB 4's, and obeyed by the phone's form, the
// desktop's row and a bank import. The example plan's payees are given made-up settings, as that export predates them.
import { importSource } from '../../src/engine/import';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ValidatingIO } from '../../harness/validator';
import { blankRow, pickPayee } from '../../src/desktop/model/register';
import { DESKTOP_AUTOFILL } from '../../src/engine/budget/changes';
import { nynabToBudget, parseNynab } from '../../src/engine/import';
import { MemoryIO } from '../../src/engine/sync';
import { entryReducer, initialForm, prefillSuggestedPayee } from '../../src/ui/sheets/entry/entry-form';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';

const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };
type Budget = ReturnType<typeof createBudget>;

/** The example plan with Starbucks always Subscriptions, Chipotle never filled in, and a never-used payee defaulting to Coffee. */
function plan() {
  const src = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/example-plan.json'), 'utf8'));
  const category = (name: string) => src.categories.find((c) => c.name === name && !c.deleted)?.id;
  const set = (name: string, categorization: string, to: string | undefined) => {
    const p = src.payees.find((x) => x.name === name);
    if (!p || (categorization !== 'none' && !to)) throw new Error(`no ${name}`);
    Object.assign(p, { categorization, default_category_id: to ?? null });
  };
  set('Starbucks', 'fixed', category('Subscriptions'));
  set('Chipotle', 'none', undefined);
  set('DD qz18 never used', 'history', category('Coffee'));
  return src;
}

function device(store: MemoryIO) {
  const io = new ValidatingIO(store, {
    shapes: null,
    unverified: 'collect',
    may: { create: true, rules: true, targets: true, loans: true, payees: true },
  });
  const origin = new Origin(store);
  origin.now = new Date(2026, 10, 21, 12).getTime();
  return { origin, budget: createBudget(origin.tab(io)) };
}
async function imported() {
  const store = new MemoryIO();
  const first = device(store);
  const path = await first.budget.importBudget(importSource({ name: 'Example', budget: plan(), formats: FORMATS }));
  await first.budget.open(path);
  return { store, path, ...first };
}
const payee = (b: Budget, name: string) => {
  const p = [...b.view().payees, ...b.view().hiddenPayees].find((x) => x.name === name);
  if (!p) throw new Error(`no payee ${name}`);
  return p;
};
const category = (b: Budget, name: string) => b.view().categories.find((c) => c.name === name)?.id;
const checking = (b: Budget) => {
  const a = b.view().accounts.find((x) => x.onBudget && !x.hidden && x.type === 'Checking');
  if (!a) throw new Error('no checking account');
  return a.id;
};
/** The category each way of entering a transaction fills in for the payee. */
function fills(b: Budget, name: string) {
  const v = b.view();
  const p = payee(b, name);
  const pick = { id: p.id, name };
  const form = initialForm(null, checking(b), '2026-11-21');
  return {
    phone:
      entryReducer(form, { type: 'pickPayee', payee: pick, lists: v, autofill: DESKTOP_AUTOFILL, fresh: true })
        .categoryId || null,
    prefilled: prefillSuggestedPayee(form, v, DESKTOP_AUTOFILL, pick).categoryId || null,
    desktop: pickPayee(blankRow(checking(b), '2026-11-21'), { payee: pick }, v, DESKTOP_AUTOFILL).categoryId,
    bank: bankCategory(b, name),
  };
}
function bankCategory(b: Budget, name: string) {
  const row = {
    date: '2026-11-20',
    payee: name,
    memo: '',
    amount: -987.65,
    category: null,
    checkNumber: null,
    ynabId: `YNAB:${name}`,
    fitId: null,
    lines: null,
  };
  const planned = b
    .opened()
    .importPreview({ accountId: checking(b), rows: [row], ofx: false, includeBeforeStart: false } as never);
  const o = planned?.rows[0]?.outcome;
  if (o?.kind !== 'new') throw new Error(`not new: ${o?.kind}`);
  return o.tx.categoryId;
}
const all = (id: string | null | undefined) => ({ phone: id, prefilled: id, desktop: id, bank: id });

describe('how a payee fills in its category', () => {
  it('comes across from nYNAB: always one, never, and a default no transaction taught', async () => {
    const { budget } = await imported();
    expect(payee(budget, 'Starbucks')).toMatchObject({
      categorization: 'fixed',
      autoFillCategoryId: category(budget, 'Subscriptions'),
    });
    expect(payee(budget, 'Chipotle')).toMatchObject({ categorization: 'none', autoFillCategoryId: null });
    expect(payee(budget, 'DD qz18 never used').autoFillCategoryId).toBe(category(budget, 'Coffee'));
    expect(payee(budget, 'DD qz18 never used').categorization ?? 'history').toBe('history');
  });

  it('is obeyed by the phone, the desktop and a bank import, with no guess where it is never', async () => {
    const { budget } = await imported();
    expect(fills(budget, 'Starbucks')).toEqual(all(category(budget, 'Subscriptions')));
    expect(fills(budget, 'Chipotle')).toEqual(all(null));
  });

  it('stays through a save in another category, which the last used one follows', async () => {
    const { budget } = await imported();
    const { id } = payee(budget, 'Starbucks');
    const coffee = category(budget, 'Coffee') as string;
    budget.opened().change({
      add: {
        accountId: checking(budget),
        transferAccountId: null,
        date: '2026-11-21',
        amount: -5,
        payee: { id, name: 'Starbucks' },
        categoryId: coffee,
        memo: '',
        cleared: false,
        flag: null,
      },
    });
    expect(payee(budget, 'Starbucks').autoFillCategoryId).toBe(category(budget, 'Subscriptions'));
    await budget.opened().setPayeeMode(id, null);
    expect(payee(budget, 'Starbucks').autoFillCategoryId).toBe(coffee);
  });

  it('gives way to the last used category while its own is gone', async () => {
    const { budget } = await imported();
    const { id } = payee(budget, 'Starbucks');
    await budget.opened().setPayeeMode(id, { mode: 'fixed', categoryId: 'GONE' });
    expect(payee(budget, 'Starbucks').categorization).toBe('history');
    expect(payee(budget, 'Starbucks').autoFillCategoryId).toBe(category(budget, 'Subscriptions'));
  });

  it('reaches another device at its next sync, writing only this device’s payees file', async () => {
    const { store, path, budget } = await imported();
    const other = device(store);
    await other.budget.open(path);
    await budget.sync();
    const before = store.snapshot();
    await budget
      .opened()
      .setPayeeMode(payee(budget, 'Chipotle').id, { mode: 'fixed', categoryId: category(budget, 'Coffee') as string });
    const after = store.snapshot();
    const changed = [...after.keys()].filter((k) => after.get(k) !== before.get(k));
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatch(/\.ynab4\/dollar-duty\.payees\.[0-9A-F-]+\.json$/i);
    await other.budget.sync();
    expect(payee(other.budget, 'Chipotle')).toMatchObject({
      categorization: 'fixed',
      autoFillCategoryId: category(budget, 'Coffee'),
    });
  });

  it('is refused offline, changing nothing', async () => {
    const { store, budget, origin } = await imported();
    const before = store.snapshot();
    origin.online = false;
    await expect(budget.opened().setPayeeMode(payee(budget, 'Starbucks').id, null)).rejects.toThrow('connection');
    expect(store.snapshot()).toEqual(before);
  });
});

describe('the import of every payee of the DD Eval plan', () => {
  it('fills in the category YNAB’s API gives as the payee’s default', () => {
    const src = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/dd-eval-plan.json'), 'utf8'));
    const made = nynabToBudget(src, FORMATS, '2026-12-22', 'nynab');
    const byName = new Map(
      [...made.entities.values()].filter((e) => e.entityType === 'payee').map((e) => [String(e.name), e]),
    );
    const nameOf = (id: unknown) =>
      id === 'Category/__ImmediateIncome__' ? 'Inflow: Ready to Assign' : made.entities.get(String(id))?.name;
    const withDefault = src.payees.filter((p) => !p.transfer_account_id && p.default_category_id);
    expect(withDefault.length).toBeGreaterThan(40);
    for (const p of withDefault)
      expect([p.name, nameOf(byName.get(p.name)?.autoFillCategoryId)]).toEqual([
        p.name,
        src.categories.find((c) => c.id === p.default_category_id)?.name,
      ]);
    const safeway = byName.get('Safeway');
    // YNAB's own adjustment payees are never filled in, there or here.
    const never = ['Manual Balance Adjustment', 'Reconciliation Balance Adjustment'].map((n) => [
      String(byName.get(n)?.entityId),
      { mode: 'none' },
    ]);
    expect(made.payees).toEqual({
      [String(safeway?.entityId)]: { mode: 'fixed', categoryId: safeway?.autoFillCategoryId },
      ...Object.fromEntries(never),
    });
  });
});
