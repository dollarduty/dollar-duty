// The budgets the desktop stories draw, by the state each one shows: the demo budget, read by the real engine, with one
// adversarial set on top (src/ui/fixtures/adversarial.ts). Every figure on screen is the engine's.
import { adversarialPhone, type EntitySet, emptyPhone, SETS } from '../../ui/fixtures/adversarial';
import { GENERATED } from '../../ui/fixtures/generated';

/** 240 transactions in Checking, two a day back from the 1st, in and out: a register far past one screen. */
export const DENSE: EntitySet = ({ month }) =>
  Array.from({ length: 240 }, (_, i) => {
    const d = new Date(`${month}-01T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - Math.floor(i / 2));
    const inflow = i % 17 === 0;
    return {
      entityType: 'transaction',
      entityId: `DSK-DENSE-${i}`,
      accountId: 'DEMO-A1',
      categoryId: inflow ? 'Category/__ImmediateIncome__' : ['A16', 'A17', 'A18'][i % 3],
      amount: inflow ? 1234.56 + i : -(3.25 + (i % 41) * 7.13),
      payeeId: ['DEMO-P0', 'DEMO-P1', 'DEMO-P5'][i % 3],
      date: d.toISOString().slice(0, 10),
      cleared: i % 5 === 0 ? 'Uncleared' : 'Cleared',
      accepted: true,
      memo: i % 7 === 0 ? 'Split with flatmates, settle at month end' : null,
    };
  });

const loader = (load: () => Promise<unknown>) => ({ loaders: [async () => ({ app: await load() })] });

/** The states every surface is drawn in. Rupees throughout (lakh grouping, ₹), as the user's own budgets are. */
export const STATES = {
  typical: loader(() => adversarialPhone(SETS.inr)),
  empty: loader(() => emptyPhone()),
  dense: loader(() => adversarialPhone(SETS.inr, DENSE, GENERATED.manyCategories, SETS.manyAccounts)),
  longNames: loader(() => adversarialPhone(SETS.inr, SETS.longNames, GENERATED.longNames)),
  large: loader(() => adversarialPhone(SETS.inr, SETS.huge, SETS.cent)),
  overspent: loader(() => adversarialPhone(SETS.inr, SETS.overspent, SETS.overbudget)),
};
