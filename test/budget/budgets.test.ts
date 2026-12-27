// This phone's budgets, and the one open now. The open budget is one object whose path is fixed at birth:
// a change reaches the budget its object is for, and what a watcher hears is that budget's receipts, in one call.
import { describe, expect, it } from 'vitest';
import { createBudgets, type Receipt } from '../../src/engine/budget/session';
import { BUDGET } from '../support/fixture';
import { add } from '../support/phone';
import { Origin } from '../support/origin';
import { sampleBudget } from '../support/sample-budget';

const OTHER = '/YNAB/Other~11111111.ynab4';
const stepsWaiting = (origin: Origin, path: string) => JSON.parse(origin.data.get(`dollar-duty.phone:${path}`) ?? '{"log":{"steps":[]}}').log.steps.length;

function phone() {
  const io = sampleBudget();
  for (const [k, v] of [...io.files]) io.files.set(k.replace(BUDGET, OTHER), v);
  const origin = new Origin(io);
  return { origin, budgets: createBudgets(origin.tab()) };
}

describe('this phone\'s budgets', () => {
  it('has no budget open at first: the open one is empty and shows nothing', () => {
    const { budgets } = phone();
    expect(budgets.opened().path).toBe('');
    expect(budgets.opened().view()).toMatchObject({ path: '', loaded: false, accounts: [] });
  });

  it('gives the open budget as one object, the same until another is opened or the phone forgets', async () => {
    const { budgets } = phone();
    budgets.open(BUDGET);
    const current = budgets.opened();
    await current.sync();
    expect(budgets.opened()).toBe(current);
    budgets.open(OTHER);
    expect(budgets.opened()).not.toBe(current);
    expect(budgets.opened().path).toBe(OTHER);
  });

  it('resolves opening to the budget opened, read by its first sync', async () => {
    const { budgets } = phone();
    const opening = budgets.open(BUDGET);
    const current = budgets.opened();
    const opened = await opening;
    expect(opened).toBe(current);
    expect(opened.view()).toMatchObject({ path: BUDGET, loaded: true });
  });

  it('lets the budget an object is for save its own change, after another budget is opened', async () => {
    const { origin, budgets } = phone();
    budgets.open(BUDGET);
    const left = budgets.opened();
    await left.sync();
    budgets.open(OTHER);
    left.change(add({ amount: -5 }));
    expect(stepsWaiting(origin, BUDGET)).toBe(1);
    expect(budgets.opened().view().waiting).toBe(0);
  });

  it('calls a watcher once per change of the open budget, with that change\'s receipts', async () => {
    const { budgets } = phone();
    budgets.open(BUDGET);
    const current = budgets.opened();
    await current.sync();
    const heard: Receipt[][] = [];
    budgets.watch(({ budget, told }) => budget === current.path && heard.push(told));
    current.change(add({ amount: -5 }));
    expect(heard).toEqual([[expect.objectContaining({ kind: 'recorded' })]]);
  });

  it('has nothing open once the phone forgets', async () => {
    const { budgets } = phone();
    budgets.open(BUDGET);
    await budgets.opened().sync();
    budgets.forget();
    expect(budgets.opened().path).toBe('');
  });
});
