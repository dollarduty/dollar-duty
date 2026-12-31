// Every command there is, by name (command.ts says what one is made of). Adding one here gives it to the command line,
// its help and, when it is made with `writes`, to plans.
import { addAccount, closeAccount, renameAccount, setOpeningBalance } from './accounts-write';
import { assign, moveMoney } from './budget-write';
import {
  createCategory,
  createGroup,
  hideCategory,
  renameCategory,
  renameGroup,
  renamePayee,
  unhideCategory,
} from './categories-write';
import {
  type Command,
  compares,
  file,
  flag,
  json,
  list,
  needed,
  option,
  reads,
  reconciles,
  reports,
  word,
  words,
  writes,
  writesAlone,
} from './command';
import { coverSpending } from './cover';
import { accounts, budget, categories, needsCategoryCommand, payeeHistory, transactions } from './read';
import { reconcile } from './reconcile';
import { goals, runway, spending, upcoming } from './reports';
import { diffStatement } from './statement';
import { setTarget } from './targets-write';
import { addTransactions, categorize, type EditFields, editTransaction } from './transactions-write';
import { undo } from './undo';

const month = word('YYYY-MM', 'month (YYYY-MM)');
const account = words('account', 'account');
const category = words('category', 'category');
const day = (name: string) => option(name, 'YYYY-MM-DD');

const READ: readonly Command[] = [
  reads('accounts', 'every account and its balances', {}, accounts),
  reads(
    'transactions',
    'the transactions that match',
    {
      account: option('account', '<account>'),
      category: option('category', '<category>'),
      payee: option('payee', '<payee>'),
      from: day('from'),
      to: day('to'),
      text: option('text', '<text>'),
      uncategorized: flag('uncategorized'),
    },
    transactions,
  ),
  reads('budget', 'a month: what each category was given, spent and has left', { month }, budget),
  reads('categories', 'every group and category, with ids', {}, categories),
  reads(
    'payee-history',
    'what a payee was paid, and in which categories',
    { payee: words('payee', 'payee') },
    payeeHistory,
  ),
  reads('needs-category', 'the transactions with no category', {}, needsCategoryCommand),
];

const REPORTS: readonly Command[] = [
  reports('spending', 'spending by category over the last months', { months: option('months', 'N') }, spending),
  reports('runway', 'how long the money lasts', {}, runway),
  reports(
    'upcoming',
    'the scheduled transactions to come, and yearly bills guessed from past years',
    { scheduled: flag('scheduled') },
    upcoming,
  ),
  reports('goals', 'how each target is going', {}, goals),
];

/** The changes a plan can hold. */
export const PLANNED: readonly Command[] = [
  writes(
    'add-account',
    'type: checking, savings, cash, credit-card, line-of-credit, loan, mortgage, investment or asset',
    {
      name: words('name', 'account name'),
      type: needed('type', '<type>'),
      balance: option('balance', 'A'),
      date: day('date'),
      offBudget: flag('off-budget', 'on-budget'),
    },
    (ctx, s: Parameters<typeof addAccount>[1]) =>
      addAccount(ctx, { ...s, ...(s.balance !== undefined && { balance: String(s.balance) }) }),
  ),
  writes(
    'rename-account',
    'a new name',
    { account: word('account', 'account'), name: words('new name', 'new account name') },
    renameAccount,
  ),
  writes(
    'close-account',
    'out of the lists, its transactions kept',
    { account },
    (ctx, s: { account: string; dryRun?: boolean }) => closeAccount(ctx, s),
  ),
  writes('reopen-account', 'back in the lists', { account }, (ctx, s: { account: string; dryRun?: boolean }) =>
    closeAccount(ctx, { ...s, reopen: true }),
  ),
  writes(
    'set-opening-balance',
    'the Starting Balance that makes the account hold A on that day (today), with the rows it has',
    { account, balance: needed('balance', 'A'), date: day('date'), overpaid: flag('overpaid') },
    setOpeningBalance,
  ),
  writes('create-group', 'a new category group', { name: words('name', 'group name') }, createGroup),
  writes(
    'rename-group',
    'a new name',
    { group: word('group', 'group'), name: words('new name', 'new group name') },
    renameGroup,
  ),
  writes(
    'create-category',
    'a new category in a group',
    { group: word('group', 'group'), name: words('name', 'category name') },
    createCategory,
  ),
  writes(
    'rename-category',
    'a new name',
    { category: word('category', 'category'), name: words('new name', 'new category name') },
    renameCategory,
  ),
  writes('hide-category', 'out of the budget, its transactions kept', { category }, hideCategory),
  writes('unhide-category', 'back in the budget', { category }, unhideCategory),
  writes(
    'rename-payee',
    'a new name; one another payee has combines the two',
    { old: word('old name', 'old payee'), new: words('new name', 'new payee name') },
    renamePayee,
  ),
  writes(
    'add-transactions',
    'new transactions (row fields: see guide)',
    { rows: json('rows', 'file.json|-', 'transaction JSON file (or - for stdin)') },
    addTransactions,
  ),
  writes(
    'edit',
    'changes one transaction',
    {
      id: word('id', 'transaction id'),
      date: day('date'),
      payee: option('payee', '<payee>'),
      category: option('category', '<category>'),
      memo: option('memo', '<memo>'),
      amount: option('amount', 'A'),
      cleared: flag('cleared', 'uncleared'),
      account: option('account', '<account>'),
      transferTo: option('transfer-to', '<account>'),
      splits: { from: 'option-json', option: 'splits', shown: '--splits <JSON list>' },
    },
    (ctx, { id, dryRun, ...fields }: EditFields & { id: string; dryRun?: boolean }) =>
      editTransaction(ctx, { id: String(id), fields, dryRun }),
  ),
  writes(
    'categorize',
    'one category for several transactions',
    { ids: list('id', 'transaction id(s)'), category: needed('category', '<category>') },
    categorize,
  ),
  writes(
    'assign',
    'what a category is given in a month',
    { month, category: word('category', 'category'), amount: word('amount', 'amount') },
    assign,
  ),
  writes(
    'move-money',
    'from one category to another',
    { month, from: word('from', 'from category'), to: word('to', 'to category'), amount: word('amount', 'amount') },
    moveMoney,
  ),
  writes(
    'set-target',
    'every: week, month, months, year, once, balance, save or debt',
    {
      category: word('category', 'category'),
      amount: option('amount', 'A'),
      every: option('every', '<every>'),
      due: option('due', 'YYYY-MM'),
      weekday: option('weekday', 'N'),
      months: option('months', 'N'),
      whole: flag('whole', 'refill'),
      remove: flag('remove'),
    },
    setTarget,
  ),
  writes(
    'cover-spending',
    'budgets what brings each overspent category to 0',
    {
      from: { ...needed('from', 'YYYY-MM'), need: '--from (YYYY-MM)' },
      to: option('to', 'YYYY-MM'),
      leftovers: flag('leftovers'),
    },
    coverSpending,
  ),
];

/** Every command but `apply`, which is made of these (apply.ts). */
export const COMMANDS: readonly Command[] = [
  ...READ,
  ...PLANNED,
  writesAlone(
    'undo',
    'takes back the newest batch, or the one named',
    { batch: { from: 'option', option: 'batch', orWord: true, shown: 'batch' } },
    undo,
  ),
  reconciles(
    'reconcile',
    'against a statement: what is off, or the rows marked reconciled',
    {
      account: word('account', 'account'),
      balance: needed('balance', 'A'),
      date: needed('date', 'YYYY-MM-DD'),
      adjust: flag('adjust'),
      overpaid: flag('overpaid'),
    },
    reconcile,
  ),
  compares(
    'diff-statement',
    'what a bank’s file has that the budget lacks, and the other way round',
    {
      account: word('account', 'account'),
      statement: file('file', 'statement file'),
      bank: option('bank', '<name>'),
      map: option('map', '<JSON>'),
    },
    (
      ctx,
      { statement, ...input }: Parameters<typeof diffStatement>[1] & { statement: { name: string; bytes: number[] } },
    ) => diffStatement(ctx, { ...input, fileName: statement.name, bytes: statement.bytes }),
  ),
  ...REPORTS,
];
