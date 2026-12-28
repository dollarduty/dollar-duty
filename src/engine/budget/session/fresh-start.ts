// Make a Fresh Start (YNAB 4's File → Make a Fresh Start, new YNAB's Fresh Start): a NEW budget made from the open one,
// which is only read. It keeps the accounts, category groups and categories (hidden ones hidden), payees by name, the
// currency and date formats, the rules, the targets and the categories' and groups' own notes. Each account starts today
// with one cleared Starting Balance equal to its working balance, as YNAB 4 enters one;
// nothing is assigned. A closed account holding nothing is left out.
//
// The new budget is written as new YNAB's export, and goes through the importer (Budgets.importBudget), so it passes the
// importer's own checks: every account's balance must come out as given here. The importer also places each starting
// balance: income for this month, or, for a debt account's debt, that account's Pre-YNAB Debt category (on new YNAB's
// rules the card's payment category), as YNAB 4 does.
//
// The rule is
// YNAB 4's dated fresh start, dated today, without carrying category balances, as new YNAB's Fresh Start carries none.
import { computeBudget, type Rules } from '../../core/math';
import { decimalDigits } from '../../core/currency';
import { desktopCulture } from '../../core/desktop-cultures';
import {
  isCardType,
  ACCOUNT_TYPES,
  type AccountType,
  HIDDEN_MASTER,
  hiddenCategoryParts,
  isBuiltInMaster,
  isTransferPayee,
  PRE_YNAB_DEBT_MASTER,
  preYnabDebtCategoryId,
  STARTING_BALANCE_PAYEE,
} from '../../core/schema';
import type { Target } from '../../core/targets';
import type { NumberLook } from '../../core/number-look';
import type {
  ImportFormats,
  NynabAccountType,
  NynabBudget,
  NynabCategory,
  NynabCategoryGroup,
} from '../../core/nynab-types';
import type { Entity } from '../../sync';
import { idFromSeed } from '../changes';
import type { FlagNames } from '../model';

export interface FreshStart {
  /** The new budget's name. */
  name: string;
  budget: NynabBudget;
  formats: ImportFormats;
  rules: Rules;
  /** How the old budget writes money, where that was chosen in Dollar Duty; the new one does the same. */
  look?: NumberLook;
  /** What the old budget has that the new one won't, a sentence each; empty when nothing is left behind. */
  left: string[];
}

/** YNAB 4's account types as new YNAB names them; the importer names them back. Those it has no name for are other assets. */
const NYNAB_TYPE: Record<AccountType, NynabAccountType> = {
  Checking: 'checking',
  Savings: 'savings',
  CreditCard: 'creditCard',
  Cash: 'cash',
  LineofCredit: 'lineOfCredit',
  Paypal: 'otherAsset',
  MerchantAccount: 'otherAsset',
  InvestmentAccount: 'otherAsset',
  Mortgage: 'mortgage',
  OtherAsset: 'otherAsset',
  OtherLiability: 'otherLiability',
};
const RENAMED_TYPES: ReadonlySet<string> = new Set(['Paypal', 'MerchantAccount', 'InvestmentAccount']);

// The importer's names for new YNAB's own groups (import/nynab.ts).
const INTERNAL_GROUP = 'Internal Master Category';
const CREDIT_CARD_GROUP = 'Credit Card Payments';
const READY_TO_ASSIGN = 'Inflow: Ready to Assign';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A target as new YNAB's goal fields, which the importer reads back (import/nynab-targets.ts). */
const goal = (t: Target | undefined): Partial<NynabCategory> =>
  t
    ? {
        goal_type: t.type,
        goal_target: Math.round(t.amount * 1000),
        goal_cadence: t.cadence,
        goal_cadence_frequency: t.cadenceFrequency,
        goal_day: t.day,
        goal_needs_whole_amount: t.wholeAmount,
        goal_target_month: t.targetMonth ? `${t.targetMonth}-01` : null,
        goal_creation_month: t.created,
        goal_snoozed_at: t.snoozed ? `${t.snoozed}-01` : null,
      }
    : {};

/**
 * The fresh start of the budget whose entities (with this device's waiting changes applied) are `entities`, made
 * `today` (yyyy-mm-dd). Pure: nothing is written; Budgets.importBudget writes what it returns.
 */
export function freshStart(
  entities: Iterable<Entity>,
  o: {
    name: string;
    today: string;
    rules: Rules;
    targets: Record<string, Target>;
    look?: NumberLook | null;
    flagNames?: FlagNames;
  },
): FreshStart {
  const all = [...entities];
  const live = all.filter((e) => !e.isTombstone);
  const ofType = (t: string) => live.filter((e) => e.entityType === t);
  const byIndex = (a: Entity, b: Entity) => Number(a.sortableIndex ?? 0) - Number(b.sortableIndex ?? 0);
  const meta = live.find((e) => e.entityType === 'budgetMetaData');
  const formats: ImportFormats = {
    currencyLocale: String(meta?.currencyLocale ?? 'en_US'),
    dateLocale: String(meta?.dateLocale ?? 'en_US'),
  };
  const digits = decimalDigits(formats.currencyLocale);
  const numbers = computeBudget(all, digits, o.today.slice(0, 7), o.rules);
  /** The currency's smallest units as milliunits. */
  const milli = (units: number) => Math.round((units * 1000) / 10 ** digits);
  const left: string[] = [];

  // Accounts in the sidebar's order, closed ones holding nothing left out.
  const accounts = ofType('account')
    .sort(byIndex)
    .map((a) => ({ a, working: numbers.accounts.get(a.entityId)?.working ?? 0 }))
    .filter(({ a, working }) => !(a.hidden === true && working === 0));
  const renamed = accounts.filter(({ a }) => RENAMED_TYPES.has(String(a.accountType))).length;
  if (renamed)
    left.push(
      `${plural(renamed, 'account')} of a type nYNAB has no name for (PayPal, Merchant, Investment) will be Other Asset accounts, on or off budget as now.`,
    );
  // YNAB 4 keeps an overdrawn bank account's starting balance in Pre-YNAB Debt; the importer counts it in Ready to Assign.
  const overdrawn = accounts.filter(
    ({ a, working }) =>
      a.onBudget !== false && working < 0 && ACCOUNT_TYPES[a.accountType as AccountType]?.asset !== false,
  ).length;
  if (overdrawn)
    left.push(`${plural(overdrawn, 'overdrawn account')} will start below zero, which comes out of Ready to Assign.`);

  // Groups and categories in desktop's order. Pre-YNAB Debt is the importer's to make, for the debts there are now; on new
  // YNAB's rules its cards are Credit Card Payments, where Pre-YNAB Debt is.
  const masters = ofType('masterCategory')
    .filter((m) => !isBuiltInMaster(m.entityId) && m.entityId !== HIDDEN_MASTER)
    .sort(byIndex);
  const groups: NynabCategoryGroup[] = [
    { id: 'fresh/internal', name: INTERNAL_GROUP, hidden: false, internal: true, deleted: false },
  ];
  const categories: NynabCategory[] = [
    {
      id: 'fresh/ready-to-assign',
      category_group_id: 'fresh/internal',
      name: READY_TO_ASSIGN,
      hidden: false,
      deleted: false,
      budgeted: 0,
      balance: 0,
    },
  ];
  const notes = new Map(
    live.flatMap((e) =>
      (e.entityType === 'category' || e.entityType === 'masterCategory') && String(e.note ?? '').trim()
        ? [[e.entityId, String(e.note)] as const]
        : [],
    ),
  );
  const category = (id: string, group: string, name: string, hidden: boolean): NynabCategory => ({
    id,
    category_group_id: group,
    name,
    hidden,
    deleted: false,
    budgeted: 0,
    balance: 0,
    note: notes.get(id) ?? null,
    ...goal(o.targets[id]),
  });
  const subs = ofType('category').sort(byIndex);
  const cards = accounts.filter(({ a }) => isCardType(a.accountType) && a.onBudget !== false);
  // Cards whose payment category goes along: every card's on new YNAB's rules, none on YNAB 4's.
  const paying = o.rules === 'nynab' ? cards : [];
  let debtTargets = 0;
  if (paying.length && !masters.some((m) => m.entityId === PRE_YNAB_DEBT_MASTER))
    masters.unshift({ entityType: 'masterCategory', entityId: PRE_YNAB_DEBT_MASTER });
  for (const m of masters) {
    if (m.entityId === PRE_YNAB_DEBT_MASTER) {
      if (paying.length) {
        groups.push({ id: 'fresh/cards', name: CREDIT_CARD_GROUP, hidden: false, deleted: false });
        for (const { a } of paying) {
          categories.push({
            ...category(preYnabDebtCategoryId(a.entityId), 'fresh/cards', String(a.accountName ?? ''), false),
            id: `fresh/card/${a.entityId}`,
          });
        }
      }
      continue;
    }
    groups.push({
      id: m.entityId,
      name: String(m.name ?? ''),
      hidden: false,
      deleted: false,
      note: notes.get(m.entityId) ?? null,
    });
    for (const s of subs)
      if (s.masterCategoryId === m.entityId)
        categories.push(category(s.entityId, m.entityId, String(s.name ?? ''), false));
  }
  // Hidden categories go back to their group, hidden; a group that is gone comes back hidden, holding them.
  const liveMasters = new Map(masters.map((m) => [m.entityId, m]));
  const byName = new Map(masters.map((m) => [String(m.name ?? '').trim(), m.entityId]));
  for (const s of subs) {
    if (s.masterCategoryId !== HIDDEN_MASTER) continue;
    const parts = hiddenCategoryParts(String(s.name ?? ''));
    const masterName = parts?.masterName || 'Hidden';
    const masterId = parts?.masterId ?? byName.get(masterName) ?? `fresh/hidden/${masterName}`;
    if (masterId === PRE_YNAB_DEBT_MASTER) continue;
    if (!liveMasters.has(masterId) && !groups.some((g) => g.id === masterId))
      groups.push({ id: masterId, name: masterName, hidden: true, deleted: false });
    categories.push(category(s.entityId, masterId, parts?.name ?? String(s.name ?? ''), true));
  }
  const carried = new Set(categories.map((c) => c.id).concat(paying.map(({ a }) => preYnabDebtCategoryId(a.entityId))));
  for (const id of Object.keys(o.targets)) if (!carried.has(id) && live.some((e) => e.entityId === id)) debtTargets++;
  if (debtTargets) left.push(`${plural(debtTargets, 'target')} on a category the new budget won’t have.`);
  const kept = new Set([
    ...categories.map((k) => k.id),
    ...groups.map((g) => g.id),
    ...(o.rules === 'nynab' ? cards.map(({ a }) => preYnabDebtCategoryId(a.entityId)) : []),
  ]);
  const leftNotes = [...notes.keys()].filter((id) => !kept.has(id)).length;
  if (leftNotes) left.push(`${plural(leftNotes, 'note')} on a category or group the new budget won’t have.`);

  // Payees by name, as YNAB 4 tells them apart; the ones hidden from the list stay behind.
  const payees = [
    { id: 'fresh/starting-balance', name: STARTING_BALANCE_PAYEE, deleted: false },
    ...ofType('payee')
      .filter(
        (p) =>
          p.enabled !== false &&
          !isTransferPayee(p.entityId) &&
          String(p.name ?? '').trim() &&
          String(p.name).trim() !== STARTING_BALANCE_PAYEE,
      )
      .map((p) => ({ id: p.entityId, name: String(p.name), deleted: false })),
  ];

  const schedules = ofType('scheduledTransaction').length;
  if (schedules) left.push(`${plural(schedules, 'scheduled transaction')}.`);
  const rules = ofType('payeeStringCondition').length;
  if (rules) left.push(`${plural(rules, 'payee rename rule')}.`);

  return {
    name: o.name,
    formats,
    rules: o.rules,
    ...(o.look && { look: o.look }),
    left,
    budget: {
      id: 'fresh-start',
      name: o.name,
      currency_format: { iso_code: desktopCulture(formats.currencyLocale)?.iso ?? '', decimal_digits: digits },
      date_format: null,
      accounts: accounts.map(({ a, working }) => ({
        id: a.entityId,
        name: String(a.accountName ?? ''),
        type: NYNAB_TYPE[a.accountType as AccountType] ?? (a.onBudget !== false ? 'checking' : 'otherAsset'),
        on_budget: a.onBudget !== false,
        closed: a.hidden === true,
        note: (a.note as string | null | undefined) ?? null,
        balance: milli(working),
        cleared_balance: milli(working),
        uncleared_balance: 0,
        deleted: false,
      })),
      flag_names: o.flagNames,
      payees,
      category_groups: groups,
      categories,
      months: [],
      transactions: accounts.map(({ a, working }) => ({
        id: idFromSeed(`fresh-start/${a.entityId}/${o.today}`),
        date: o.today,
        amount: milli(working),
        cleared: 'cleared' as const,
        approved: true,
        account_id: a.entityId,
        payee_id: 'fresh/starting-balance',
        category_id: a.onBudget !== false ? 'fresh/ready-to-assign' : null,
        deleted: false,
      })),
      subtransactions: [],
      scheduled_transactions: [],
      scheduled_subtransactions: [],
    },
  };
}
