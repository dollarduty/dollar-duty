// Ids and values YNAB 4 desktop gives a meaning of its own: categories with no entity in the files, the ids of
// transfers and of month budgets, flags and cleared states. The sync carries entities without reading them; the
// budget is what reads them.

/** Income for this month and for next month: categories with no entity in the files. */
export const IMMEDIATE_INCOME = 'Category/__ImmediateIncome__';
export const DEFERRED_INCOME = 'Category/__DeferredIncome__';
export const isIncome = (categoryId: unknown) => categoryId === IMMEDIATE_INCOME || categoryId === DEFERRED_INCOME;
/** The category of a split transaction; its lines carry the real ones. */
export const SPLIT = 'Category/__Split__';
/** Desktop's built-in uncategorised row (UncategorizedMasterCategory); it has no entity in the files. */
export const UNCATEGORIZED = 'Category/__Uncategorized__';
/** The master category desktop moves hidden categories into. */
export const HIDDEN_MASTER = 'MasterCategory/__Hidden__';
/**
 * The sortableIndex of each master category desktop keeps in its list without an entity in the files (the list's
 * constructor): Uncategorized, Income, and the internal one that holds Split.
 */
export const BUILT_IN_MASTER_INDEXES = [0, 1073741823, 1610612735] as const;
/**
 * Desktop's Income and internal (Split's) master categories by id.
 * Desktop makes them itself, but some budgets hold them as entities too, at their built-in indexes; desktop takes
 * those for its own, which no category list shows (BaseCategoryContainer) and no edit reaches.
 */
export const isBuiltInMaster = (id: unknown) =>
  id === 'MasterCategory/__Income__' || id === 'MasterCategory/__Internal__';

/**
 * Desktop's name for a hidden category, "OldMaster ` Sub ` OldMasterId" (MangledHiddenNameComponents), which is how
 * it knows where to show it again. Neither name may hold a "`".
 */
export const hiddenCategoryName = (masterName: string, name: string, masterId: string) =>
  `${masterName.trim()} \` ${name.trim()} \` ${masterId.trim()}`;
/** The parts of a hidden category's name; the old master's id is null in desktop's older two-part form. */
export function hiddenCategoryParts(
  name: string,
): { masterName: string; name: string; masterId: string | null } | null {
  const parts = name.split('`').map((p) => p.trim());
  if (parts.length !== 2 && parts.length !== 3) return null;
  return { masterName: parts[0], name: parts[1], masterId: parts[2] || null };
}

const TRANSFER_PAYEE = 'Payee/Transfer:';
/** The payee desktop gives a transfer into `accountId`. */
export const transferPayeeId = (accountId: string) => `${TRANSFER_PAYEE}${accountId}`;
export const isTransferPayee = (payeeId: unknown) => typeof payeeId === 'string' && payeeId.startsWith(TRANSFER_PAYEE);
/** Desktop's id for the other side of a transfer (spec A10). */
export const transferPartnerId = (transactionId: string) => `${transactionId}_T_0`;

/** A month's budget ("yyyy-mm"), and one category's budgeted amount and note in it. Both ids are fixed by their content. */
export const monthBudgetId = (month: string) => `MB/${month}`;
export const categoryBudgetId = (month: string, categoryId: string) => `MCB/${month}/${categoryId}`;
/** The month of a category budget id, or null for any other id. */
export const monthOfCategoryBudget = (entityId: string) => /^MCB\/(\d{4}-\d{2})\//.exec(entityId)?.[1] ?? null;

/** YNAB 4's flag colours. */
export const FLAGS = ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple'] as const;
export const flagOf = (flag: unknown): string | null =>
  typeof flag === 'string' && (FLAGS as readonly string[]).includes(flag) ? flag : null;

/** A transaction's `cleared`: "Cleared" and "Reconciled" are cleared; anything else, or none, is not. */
export const isCleared = (state: unknown) => state === 'Cleared' || state === 'Reconciled';

/**
 * Desktop's account types, by the name the files store: whether each holds money (an asset) and
 * whether desktop suggests budgeting it.
 */
export const ACCOUNT_TYPES = {
  Checking: { asset: true, onBudget: true },
  Savings: { asset: true, onBudget: true },
  CreditCard: { asset: false, onBudget: true },
  Cash: { asset: true, onBudget: true },
  LineofCredit: { asset: false, onBudget: true },
  Paypal: { asset: true, onBudget: true },
  MerchantAccount: { asset: true, onBudget: true },
  InvestmentAccount: { asset: true, onBudget: false },
  Mortgage: { asset: false, onBudget: false },
  OtherAsset: { asset: true, onBudget: false },
  OtherLiability: { asset: false, onBudget: false },
} as const;
export type AccountType = keyof typeof ACCOUNT_TYPES;

/** A credit account in new YNAB: a credit card or a line of credit. On budget, each has a payment category on its rules. */
export const isCardType = (type: unknown): boolean => type === 'CreditCard' || type === 'LineofCredit';

/** The master category desktop keeps each account's starting debt in, and that account's category in it. */
export const PRE_YNAB_DEBT_MASTER = 'MasterCategory/__PreYNABDebtMaster__';
export const PRE_YNAB_DEBT_MASTER_NAME = 'Pre-YNAB Debt';
export const preYnabDebtCategoryId = (accountId: string) => `Category/PreYNABDebt/${accountId}`;

/** The payee desktop gives every account's starting balance. */
export const STARTING_BALANCE_PAYEE = 'Starting Balance';
// Desktop's own words for a reconciliation's and an adjustment's transaction (StringResources: BalanceAdjustmentReconcilePayee, BalanceAdjustmentPayee, AutomaticTransactionMemo).
export const RECONCILE_ADJUSTMENT_PAYEE = 'Reconciliation Balance Adjustment';
export const MANUAL_ADJUSTMENT_PAYEE = 'Manual Balance Adjustment';
export const AUTOMATIC_MEMO = 'Entered automatically by YNAB';
/** Payee names desktop reserves for imported transactions: a payee of one of these names is created disabled. */
export const RESERVED_IMPORT_PAYEES: ReadonlySet<string> = new Set([
  'ACH Credit',
  'ACH Debit',
  'ACH Deposit',
  'Automatic Deposit',
  'Automatic Withdrawal',
  'Bank Card Purchase',
  'Cash',
  'Cashed Check',
  'Check',
  'Checkcard Purchase',
  'Credit',
  'Credit Memo',
  'Customer Withdrawal',
  'Debit Memo',
  'Deposit',
  'Deposit - Thank you',
  'Forced Check',
  'Home Banking Xfer',
  'Inclearings Check',
  'Miline Transfer-in',
  'Miline Transfer-out',
  'Purchase',
  'Point of Sale',
  'POS Refund',
  'On-US Check Withdrawal',
  'Starting Balance',
  'Teller Cashed Check',
  'Transfer Credit',
  'Transfer Debit',
  'Withdrawal',
]);

/** The highest and lowest sortableIndex a file can hold (32 bits). */
const INT_MAX = 2147483647;
const INT_MIN = -2147483648;
/**
 * The sortableIndex desktop gives an item added after one at `after` (null at the top) and before one at `before`
 * (null at the end), as desktop places it. Null when desktop would first renumber
 * its neighbours, which this does not do.
 */
export function sortableIndexBetween(after: number | null, before: number | null): number | null {
  if (after === null) return before === null ? 0 : before <= INT_MIN + 1 ? null : Math.trunc((INT_MIN + before) / 2);
  if (before !== null && (before === after || before === after + 1)) return null;
  if (before === null) return after === INT_MAX - 1 ? INT_MAX : Math.trunc((after + INT_MAX) / 2);
  return Math.trunc((after + before) / 2);
}
