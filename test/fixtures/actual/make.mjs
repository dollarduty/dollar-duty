// Makes the made-up Actual budgets in test/fixtures/actual with Actual's own code (@actual-app/api), and saves each
// export beside the monthly figures Actual itself shows. Nothing here is real data.
import * as api from '@actual-app/api';
import { readFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
const out = process.argv[2];
const version = JSON.parse(readFileSync(new URL('./node_modules/@actual-app/api/package.json', import.meta.url), 'utf8')).version;
const dir = new URL('./data', import.meta.url).pathname;
rmSync(dir, { recursive: true, force: true }); mkdirSync(dir); mkdirSync(out, { recursive: true });
const actual = await api.init({ dataDir: dir });
// Actual's own screen sets the flag for a month and every month after it; the public API refuses income categories.
const carry = (startMonth, category, flag) => actual.send('budget/set-carryover', { startMonth, category, flag });

async function household(name, tracking) {
  let ids = {};
  await api.runImport(name, async () => {
    if (tracking) await api.setPreference('budgetType', 'tracking');
    await api.setPreference('defaultCurrencyCode', 'USD');
    await api.setPreference('numberFormat', 'comma-dot');
    await api.setPreference('dateFormat', 'MM/dd/yyyy');
    const acct = async (n, offbudget = false) => api.createAccount({ name: n, offbudget }, 0);
    const checking = await acct('Checking'), savings = await acct('Savings'), visa = await acct('Visa');
    const broker = await acct('Brokerage', true), loan = await acct('Car Loan', true), old = await acct('Old Bank');
    for (const g of await api.getCategoryGroups()) for (const c of g.categories ?? []) if (!g.is_income) await api.deleteCategory(c.id);
    for (const g of await api.getCategoryGroups()) if (!g.is_income) await api.deleteCategoryGroup(g.id);
    const inc = (await api.getCategoryGroups()).find((g) => g.is_income);
    const incCat = async (n) => (inc.categories.find((c) => c.name === n)?.id) ?? api.createCategory({ name: n, group_id: inc.id, is_income: true });
    const salary = await incCat('Salary'), opening = await incCat('Starting Balances'), interest = await incCat('Interest');
    const bills = await api.createCategoryGroup({ name: 'Bills' }), daily = await api.createCategoryGroup({ name: 'Everyday' }), away = await api.createCategoryGroup({ name: 'Put Away', hidden: true });
    const cat = (n, g, x = {}) => api.createCategory({ name: n, group_id: g, ...x });
    const rent = await cat('Rent', bills), power = await cat('Power', bills);
    const food = await cat('Groceries', daily), out_ = await cat('Eating Out', daily), work = await cat('Work Costs', daily), merged = await cat('Snacks', daily);
    const gifts = await cat('Gifts', away, { hidden: true }), invest = await cat('Investing', away);
    ids = { checking, savings, visa, broker, loan, old, salary, opening, interest, rent, power, food, out_, work, gifts, invest };
    const payee = async (n) => api.createPayee({ name: n });
    const boss = await payee('Acme Pay'), shop = await payee('Corner Shop'), cafe = await payee('Café Luna'), land = await payee('Landlord'), dup = await payee('Corner Shop 12');
    const xfer = Object.fromEntries((await api.getPayees()).filter((p) => p.transfer_acct).map((p) => [p.transfer_acct, p.id]));
    const add = (a, txs) => api.addTransactions(a, txs, { runTransfers: true, learnCategories: false });
    const start = (amount) => ({ date: '2026-06-01', amount, category: opening, payee_name: 'Starting Balance', starting_balance_flag: true, cleared: true });
    await add(checking, [start(250000)]); await add(savings, [start(500000)]); await add(visa, [start(-42055)]); await add(old, [start(12000)]);
    await add(broker, [{ ...start(1000000), category: null }]); await add(loan, [{ ...start(-800000), category: null }]);
    const months = ['06', '07', '08', '09', '10', '11'];
    for (const [i, m] of months.entries()) {
      await add(checking, [
        { date: `2026-${m}-01`, amount: 320000 + i * 1111, category: salary, payee: boss, cleared: true, reconciled: i < 3 },
        { date: `2026-${m}-02`, amount: -120000, category: rent, payee: land, notes: `Rent ${m}`, cleared: true, reconciled: i < 3 },
        { date: `2026-${m}-12`, amount: -(5021 + i * 733), category: power, payee_name: 'City Power', cleared: i < 5 },
        { date: `2026-${m}-20`, amount: -30000, payee: xfer[savings], cleared: true },
        { date: `2026-${m}-25`, amount: -20000, payee: xfer[visa], notes: 'Card payment' },
      ]);
      await add(visa, [
        { date: `2026-${m}-05`, amount: -(21037 + i * 919), category: food, payee: i % 2 ? shop : dup },
        { date: `2026-${m}-14`, amount: -(6000 + i * 1507), category: out_, payee: cafe, notes: 'Dinner 🍝' },
        { date: `2026-${m}-18`, amount: -(9000 + i * 100), category: work, payee_name: 'Rail' },
      ]);
      await add(savings, [{ date: `2026-${m}-28`, amount: 417 + i, category: interest, payee_name: 'Bank' }]);
    }
    await add(checking, [
      { date: '2026-07-08', amount: -15000, payee: xfer[broker], category: invest },
      { date: '2026-08-08', amount: -25000, payee: xfer[loan], category: invest, notes: 'Extra loan payment' },
      { date: '2026-07-09', amount: -10000, payee: shop, notes: 'Big shop', subtransactions: [
        { amount: -6000, category: food, notes: 'Food' }, { amount: -2500, category: gifts }, { amount: -1500, category: merged, notes: 'Crisps' }] },
      { date: '2026-08-15', amount: 50000, payee: boss, subtransactions: [
        { amount: 65000, category: salary }, { amount: -10000, payee: xfer[savings] }, { amount: -5000, category: work, notes: 'Held back' }] },
      { date: '2026-08-19', amount: -3333, payee: shop, notes: 'Not sorted yet' },
      { date: '2026-10-19', amount: 1200, payee_name: 'Found money' },
      { date: '2026-09-09', amount: 27000, category: work, payee: boss, notes: 'Claimed back', imported_id: 'BANK-1' },
      { date: '2026-09-10', amount: -999, category: food, payee: shop },
    ]);
    await add(broker, [{ date: '2026-09-30', amount: 12345, payee_name: 'Growth' }]);
    await add(loan, [{ date: '2026-09-30', amount: -3456, payee_name: 'Interest' }]);
    const gone = (await api.getTransactions(checking, '2026-09-10', '2026-09-10')).find((t) => t.amount === -999);
    await api.deleteTransaction(gone.id);
    await add(old, [{ date: '2026-07-30', amount: -12000, payee: xfer[checking] }]);
    await api.closeAccount(old);
    const plan = { [rent]: 120000, [power]: 6000, [food]: 22000, [out_]: 7000, [work]: 0, [gifts]: 1000, [invest]: 20000, [merged]: 500 };
    for (const [i, m] of [...months, '12'].entries()) for (const [c, a] of Object.entries(plan)) if (a) await api.setBudgetAmount(`2026-${m}`, c, a + (c === food ? i * 500 : 0));
    await api.setBudgetAmount('2026-11', rent, 0); await api.setBudgetAmount('2027-01', gifts, 2500); await api.setBudgetAmount('2026-10', invest, -5000);
    // Work Costs runs a balance below zero that stays on it for some months only.
    for (const [m, on] of [['2026-06', true], ['2026-08', false], ['2026-10', true], ['2026-11', false]]) await carry(m, work, on);
    if (!tracking) {
      await carry('2026-08', salary, true); await carry('2026-11', salary, false); await carry('2026-10', interest, true); await carry('2026-11', interest, false);
    }
    await api.deleteCategory(merged, food);
    await api.mergePayees(shop, [dup]);
    await api.updateNote(food, 'Shop on Fridays\n#template 220'); await api.updateNote(`budget-2026-07`, 'Holiday month'); await api.updateNote(`account-${visa}`, 'Pay on the 25th'); await api.updateNote(bills, 'All fixed');
    await api.createRule({ stage: null, conditionsOp: 'and', conditions: [{ field: 'payee', op: 'is', value: shop }], actions: [{ op: 'set', field: 'category', value: food }] });
    const S = async (n, date, amount, x = {}) => api.createSchedule({ name: n, posts_transaction: false, payee: land, account: checking, amount, amountOp: 'is', date, ...x });
    const r = (frequency, start, x = {}) => ({ frequency, interval: 1, patterns: [], skipWeekend: false, start, endMode: 'never', ...x });
    await S('Rent', r('monthly', '2027-01-02'), -120000);
    await S('Cleaner', r('weekly', '2026-12-25', { interval: 2 }), -4000);
    await S('Weekly', r('weekly', '2026-12-26'), -1500);
    await S('Insurance', r('yearly', '2027-03-04'), -60000);
    await S('Quarter', r('monthly', '2027-02-01', { interval: 3 }), -9000);
    await S('Daily coffee', r('daily', '2026-12-28'), -300);
    await S('Every 5 weeks', r('weekly', '2027-01-08', { interval: 5 }), -700);
    await S('Mid and end', r('monthly', '2027-01-01', { patterns: [{ type: 'day', value: 15 }, { type: 'day', value: -1 }] }), 100000, { payee: boss });
    await S('First Friday', r('monthly', '2027-01-01', { patterns: [{ type: 'FR', value: 1 }] }), -800);
    await S('Ends', r('monthly', '2027-01-10', { endMode: 'after_n_occurrences', endOccurrences: 3 }), -2100);
    await S('Weekend skip', r('monthly', '2027-01-16', { skipWeekend: true, weekendSolveMode: 'after' }), -2200);
    await S('Once', '2027-02-14', -5500);
    await S('About', r('monthly', '2027-01-20'), -7000, { amountOp: 'isapprox' });
    await S('Between', r('monthly', '2027-01-21'), { num1: -8000, num2: -6000 }, { amountOp: 'isbetween' });
    await S('To savings', r('monthly', '2027-01-20'), -30000, { payee: xfer[savings] });
  });
  // Holding money needs a worked-out To Budget, which Actual doesn't have while importing.
  if (!tracking) { await api.holdBudgetForNextMonth('2026-07', 50000); await api.holdBudgetForNextMonth('2026-10', 1000); }
  const months = [];
  for (const month of await api.getBudgetMonths()) {
    if (month > '2027-02') continue;
    const m = await api.getBudgetMonth(month);
    months.push({ month, toBudget: m.toBudget, forNextMonth: m.forNextMonth, incomeAvailable: m.incomeAvailable, lastMonthOverspent: m.lastMonthOverspent, totalBudgeted: m.totalBudgeted,
      categories: Object.fromEntries(m.categoryGroups.filter((g) => !g.is_income).flatMap((g) => g.categories.map((c) => [c.id, [c.budgeted, c.spent, c.balance]]))),
      income: Object.fromEntries(m.categoryGroups.filter((g) => g.is_income).flatMap((g) => g.categories.map((c) => [c.id, c.received]))) });
  }
  const accounts = {};
  for (const a of await api.getAccounts()) accounts[a.id] = await api.getAccountBalance(a.id, new Date('2030-01-01'));
  return { zip: await api.exportBudget(), figures: { madeWith: `@actual-app/api ${version}`, ids, accounts, months, schedules: await api.getSchedules() } };
}
for (const [file, name, tracking] of [['envelope', 'Made-up Household', false], ['tracking', 'Made-up Tracking', true]]) {
  const { zip, figures } = await household(name, tracking);
  writeFileSync(`${out}/${file}.zip`, zip); writeFileSync(`${out}/${file}.json`, JSON.stringify(figures, null, 1) + '\n');
}
await api.shutdown();
