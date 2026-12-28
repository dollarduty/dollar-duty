// The transaction form as a value and the steps that change it, with no screen in sight: what the sheet starts with
// for a new or an existing transaction, what each tap does to it, what it makes of the form when Save is pressed.
// The sheet (entry.tsx) draws the form and sends actions here.
import type { Autofill } from '../../../engine/budget/changes';
import type { BudgetView } from '../../../engine/budget/session';
import type { CardPayment } from '../../../engine/budget/plan';
import { type CategoryGuess, guessCategory } from '../../../engine/budget/view';
import type { Draft, Frequency, PayeeSuggestion, Scheduled, Transaction } from '../../../engine/budget/model';
import {
  amountText as amountTextOf,
  needsCategory as needsCategoryFor,
  onPad,
  type OneTime,
  type Split,
  splitOf as engineSplitOf,
  type TransactionInput,
  transactionDraft,
  typedAmount,
} from '../../../engine/edit';

/** What the form needs of the budget. */
export type Lists = Pick<BudgetView, 'accounts' | 'categories' | 'payees' | 'currency'> &
  Partial<Pick<BudgetView, 'groups' | 'hiddenAccounts' | 'payeeSuggestion' | 'linePayees'>>;

/** `move`: the accounts a saved transaction or schedule can move to (desktop's Move to account). */
export type Page =
  | 'payee'
  | 'category'
  | 'account'
  | 'to'
  | 'move'
  | 'split'
  | 'lineCategory'
  | 'linePayee'
  | 'lineTo'
  | 'flags';
export type Kind = 'out' | 'in' | 'transfer';
export type PickedPayee = { id: string | null; name: string };

/** A line of a split as typed. A blank amount takes what is left to assign, when it is the only blank one. */
export interface FormLine {
  /** The line's id in the transaction; null for a new one. */
  id: string | null;
  categoryId: string;
  amountText: string;
  /** Money in on this line, against the transaction's kind. */
  inflow: boolean;
  memo: string;
  /** The account the line transfers to; absent or '' for none. */
  transferTo?: string;
  /** A payee picked for the line, null for the transaction's; absent leaves the one it has. */
  payee?: PickedPayee | null;
}

export interface EntryForm {
  kind: Kind;
  /** For transfers, accountId is where the money comes from and toAccountId where it goes. */
  toAccountId: string;
  amountText: string;
  payee: PickedPayee | null;
  /** The payee was prefilled from recent transactions: shown plainly, with no Suggested mark on it or its category, until one is picked. */
  payeeSuggested?: boolean;
  categoryId: string;
  /** The category was suggested for the payee (its own, or a guess), shown as Suggested until one is picked. */
  categoryGuess?: CategoryGuess | null;
  accountId: string;
  date: string;
  showCalendar: boolean;
  memo: string;
  /** The check number, '' for none; a scheduled transaction has none. */
  checkNumber: string;
  cleared: boolean;
  /** The person set Cleared, or the transaction already has its own: picking another account no longer changes it. */
  clearedSet: boolean;
  flag: string;
  /** How often it comes, for a scheduled transaction; null for one entered in the register. */
  repeat: Frequency | null;
  /** The person chose how often, or the transaction already has its own: another date no longer changes it. */
  repeatSet: boolean;
  /** A split's lines, which carry its categories; null when it isn't one. */
  lines: FormLine[] | null;
  /** The transaction was a split when the form opened: saving it without lines makes it a plain one. */
  wasSplit: boolean;
  /** The line whose category is being picked. */
  lineIndex: number;
  /** The pages pushed over the form, last on top. */
  pages: Page[];
  /** The amount is typed on the app's own number pad, open when adding a transaction. */
  padOpen: boolean;
  confirmDelete: boolean;
  /** Save was pressed with no category; asks whether to save it uncategorized. */
  confirmNoCategory: boolean;
  /** Save was pressed on a reconciled transaction whose amount or date changed; asks to save it anyway. */
  confirmReconciled: boolean;
}

/**
 * Whether an income category may turn the form to Inflow: only while its amount is blank (UI-07). An amount already
 * typed, filled in from the payee, or loaded from an existing transaction keeps the sign it has, so the sign a person
 * saw cannot change behind them. A transfer has no category to take a sign from.
 */
const turnsToInflow = (f: EntryForm) => f.kind !== 'transfer' && !Number(f.amountText);

/** A transfer is edited from one of its sides: the one money leaves ('from') or the one it reaches ('to'). */
export const editedFromSide = (original: Transaction | undefined) =>
  original?.transferAccountId ? (original.amount < 0 ? 'from' : 'to') : null;

/**
 * A new form as a payment to a card (engine/budget/plan/card-payment.ts): the transfer filled in as far as it is known. With
 * all of it known the pad stays away, so Save is at hand; the amount is a tap away.
 */
export function paymentForm(f: EntryForm, p: CardPayment): EntryForm {
  return {
    ...f,
    kind: 'transfer',
    accountId: p.from ?? '',
    toAccountId: p.cardId,
    amountText: p.amount ? String(p.amount) : '',
    padOpen: !p.amount,
  };
}

/** Whether the form is still that payment: money from another account into the card. */
export const isPayment = (f: EntryForm, p: CardPayment) => f.kind === 'transfer' && f.toAccountId === p.cardId;

/** Whether the form may become a transfer: a new transaction may, and an existing one only if it already is one. */
export const canBeTransfer = (original: Transaction | undefined) => !original || Boolean(original.transferAccountId);

/**
 * The form for a new transaction, or for `original` as seen from its own account. A new one is dated `startDate` (today,
 * unless the sheet remembers another day); an existing one keeps its own date. `clears`: a new one starts cleared (its
 * account is Cash, clearsOnEntry).
 */
export function initialForm(
  original: Transaction | Scheduled | null | undefined,
  firstAccount: string,
  today: string,
  startDate: string = today,
  clears = false,
  startCategory?: { id: string; income: boolean },
  draft?: Draft | null,
  draftRepeat: Frequency | null = null,
  currency: Pick<Lists['currency'], 'digits' | 'decimal'> = { digits: 2, decimal: '.' },
): EntryForm {
  // A split line's amount is typed in a text field, in the budget's number format; the main one on the pad, always with a ".".
  const lineText = (amount: number) => amountTextOf(Math.abs(amount), currency);
  const side = editedFromSide(original ?? undefined);
  const base: EntryForm = {
    kind: original
      ? original.transferAccountId
        ? 'transfer'
        : original.amount > 0
          ? 'in'
          : 'out'
      : startCategory?.income
        ? 'in'
        : 'out',
    toAccountId: original?.transferAccountId ? (side === 'from' ? original.transferAccountId : original.accountId) : '',
    amountText: original ? String(Math.abs(original.amount)) : '',
    payee:
      original && !original.transferAccountId && original.payee ? { id: original.payeeId, name: original.payee } : null,
    categoryId: original ? (original.categoryId ?? '') : (startCategory?.id ?? ''),
    payeeSuggested: false,
    accountId: original
      ? original.transferAccountId && side === 'to'
        ? original.transferAccountId
        : original.accountId
      : firstAccount,
    date: original?.date ?? startDate,
    showCalendar: false,
    memo: original?.memo ?? '',
    checkNumber: original?.checkNumber ?? '',
    cleared: original ? Boolean(original.cleared) : clears,
    clearedSet: Boolean(original),
    flag: original?.flag ?? '',
    repeat: original && 'frequency' in original ? original.frequency : null,
    repeatSet: Boolean(original),
    lines: original?.lines
      ? original.lines.map((l) => ({
          id: l.id,
          categoryId: l.categoryId ?? '',
          amountText: lineText(l.amount),
          inflow: l.amount > 0,
          memo: l.memo,
          transferTo: l.transferAccountId ?? '',
        }))
      : null,
    wasSplit: Boolean(original?.split),
    lineIndex: 0,
    pages: [],
    padOpen: !original,
    confirmDelete: false,
    confirmNoCategory: false,
    confirmReconciled: false,
  };
  if (!draft) return base;
  // Reopened after Undo with the draft that was saved: exactly the values entered, and the pad away so Save is at hand.
  return {
    ...base,
    kind: draft.transferAccountId ? 'transfer' : draft.amount > 0 ? 'in' : 'out',
    toAccountId: draft.transferAccountId ?? '',
    amountText: String(Math.abs(draft.amount)),
    payee: draft.transferAccountId ? null : draft.payee ? { id: draft.payee.id, name: draft.payee.name } : null,
    categoryId: draft.categoryId ?? '',
    categoryGuess: null,
    accountId: draft.accountId,
    date: draft.date,
    memo: draft.memo,
    checkNumber: draft.checkNumber ?? '',
    cleared: draft.cleared,
    flag: draft.flag ?? '',
    ...(!original && { repeat: draftRepeat, repeatSet: true }),
    lines: draft.lines?.length
      ? draft.lines.map((l) => ({
          id: l.id,
          categoryId: l.categoryId ?? '',
          amountText: lineText(l.amount),
          inflow: l.amount > 0,
          memo: l.memo,
          transferTo: l.transferAccountId ?? '',
          ...(l.payee !== undefined && { payee: l.payee }),
        }))
      : null,
    padOpen: false,
  };
}

/**
 * Opens a new transaction with the suggested payee and its usual category (engine/budget/view/payee-prefill.ts), filling
 * only what is blank: an account or category context stays, and a given category keeps the payee only when the payee's
 * own or guessed category matches it. Never fills an amount or memo. Only for a new transaction: the sheet calls this
 * without an original, so editing an existing transaction or a schedule keeps what it has.
 */
export function prefillSuggestedPayee(
  f: EntryForm,
  lists: Lists,
  autofill: Autofill,
  suggestion: PayeeSuggestion | null | undefined,
): EntryForm {
  if (!suggestion || f.payee) return f;
  const known = lists.payees.find((p) => p.id === suggestion.id);
  if (!known) return f;
  const usual = known.autoFillCategoryId ? lists.categories.find((c) => c.id === known.autoFillCategoryId) : undefined;
  const guess =
    !usual && known.categorization !== 'none' && f.kind !== 'transfer' && !f.lines
      ? guessCategory(known.name, lists, known.id)
      : null;
  const fill = usual
    ? { categoryId: usual.id, income: usual.income, guess: { categoryId: usual.id, why: 'usual' } as CategoryGuess }
    : guess
      ? { categoryId: guess.categoryId, income: false, guess }
      : null;
  if (f.categoryId) {
    if (!fill || fill.categoryId !== f.categoryId) return f;
    return { ...f, payee: { id: known.id, name: known.name }, payeeSuggested: true };
  }
  const next: EntryForm = { ...f, payee: { id: known.id, name: known.name }, payeeSuggested: true };
  const onBudget = lists.accounts.find((a) => a.id === f.accountId)?.onBudget !== false;
  if (!fill || !autofill.category || !onBudget) return next;
  next.categoryId = fill.categoryId;
  next.categoryGuess = fill.guess;
  if (fill.income && turnsToInflow(next)) next.kind = 'in';
  return next;
}

export type EntryAction =
  | { type: 'kind'; kind: Kind }
  | { type: 'amount'; text: string }
  | { type: 'memo'; memo: string }
  | { type: 'checkNumber'; checkNumber: string }
  | { type: 'cleared'; cleared: boolean }
  | { type: 'flag'; flag: string }
  /** `once`, here and on a date: whether a new transaction on the form's date may be a one-time schedule (oneTime). */
  | { type: 'repeat'; repeat: Frequency | null; once?: OneTime }
  | { type: 'date'; date: string; once?: OneTime }
  | { type: 'calendar'; open: boolean }
  /** The Date row: folds the pad away and opens or closes the calendar. */
  | { type: 'toggleCalendar' }
  | { type: 'pad'; open: boolean }
  /** Tapping the big amount: the pad opens and the calendar folds away. */
  | { type: 'editAmount' }
  | { type: 'push'; page: Page }
  /** The nav stack left this page; it and anything above it go. */
  | { type: 'popped'; page: Page }
  /** `fresh`: the form adds a transaction, which a payee's memo and amount may fill in too. */
  | { type: 'pickPayee'; payee: PickedPayee; lists: Lists; autofill: Autofill; fresh: boolean }
  /** `income`: the category is income for this month or next. */
  | { type: 'pickCategory'; categoryId: string; income: boolean }
  /** `clears`: the account picked starts a new transaction cleared (clearsOnEntry). */
  | { type: 'pickAccount'; accountId: string; target: boolean; clears?: boolean }
  /** Makes the transaction a split and opens its lines: its category goes to the first line, and a second waits for the rest. */
  | { type: 'split' }
  /** Back to a plain transaction, with the category picked. */
  | { type: 'unsplit' }
  | { type: 'addLine' }
  | { type: 'removeLine'; index: number }
  | { type: 'line'; index: number; set: Partial<Pick<FormLine, 'amountText' | 'inflow' | 'memo'>> }
  | { type: 'editLineCategory'; index: number }
  | { type: 'pickLineCategory'; categoryId: string; income: boolean }
  | { type: 'editLinePayee'; index: number }
  /** The payee of the line being edited; null for the transaction's. */
  | { type: 'pickLinePayee'; payee: PickedPayee | null }
  | { type: 'editLineTo'; index: number }
  /** The account the line being edited transfers to; '' for none. A line to a budget account needs no category. */
  | { type: 'pickLineTo'; accountId: string; keepsCategory: boolean }
  | { type: 'confirmDelete'; open: boolean }
  | { type: 'confirmNoCategory'; open: boolean }
  | { type: 'confirmReconciled'; open: boolean };

/** The actions that open a page to type into first (Payee, Category, a split line's Payee or Category): the keyboard comes up with the tap. */
export function opensSearchPage(a: EntryAction): boolean {
  return (
    (a.type === 'push' && (a.page === 'payee' || a.page === 'category')) ||
    a.type === 'editLineCategory' ||
    a.type === 'editLinePayee'
  );
}

/**
 * Closing the number pad any way (Done, or a tap on another field) settles a typed sum into its amount, as '=' would:
 * "100+20" becomes "120.00". `settle` is the pad's '=' for the budget's currency.
 */
export function settlePad(prev: EntryForm, next: EntryForm, settle: (text: string) => string): EntryForm {
  if (!prev.padOpen || next.padOpen) return next;
  const amountText = settle(next.amountText);
  return amountText === next.amountText ? next : { ...next, amountText };
}

/** The payee a line has of its own: the one picked, else the one the budget has for it. */
export function ownPayee(l: FormLine, lists: Pick<Lists, 'linePayees'>): PickedPayee | null {
  return l.payee !== undefined ? l.payee : (l.id && lists.linePayees?.[l.id]) || null;
}

export function entryReducer(f: EntryForm, a: EntryAction): EntryForm {
  switch (a.type) {
    case 'kind':
      return { ...f, kind: a.kind };
    case 'amount':
      return { ...f, amountText: a.text };
    case 'memo':
      return { ...f, memo: a.memo };
    case 'checkNumber':
      return { ...f, checkNumber: a.checkNumber };
    case 'cleared':
      return { ...f, cleared: a.cleared, clearedSet: true };
    case 'flag':
      return { ...f, flag: a.flag };
    case 'repeat':
      // Never is a choice only where Once is the other one.
      return { ...f, repeat: a.repeat, repeatSet: a.repeat !== null || (a.once ?? 'no') !== 'no' };
    case 'date':
      if (!a.once) return { ...f, date: a.date };
      // Once is for a day ahead: back on today or before, it is a plain transaction again.
      if (f.repeat === 'Once' && a.once === 'no') return { ...f, date: a.date, repeat: null, repeatSet: false };
      return { ...f, date: a.date, ...(!f.repeatSet && { repeat: a.once === 'default' ? 'Once' : null }) };
    case 'calendar':
      return { ...f, showCalendar: a.open };
    case 'toggleCalendar':
      return { ...f, padOpen: false, showCalendar: !f.showCalendar };
    case 'pad':
      return { ...f, padOpen: a.open };
    case 'editAmount':
      return { ...f, showCalendar: false, padOpen: true };
    case 'push':
      return { ...f, padOpen: false, showCalendar: false, pages: [...f.pages, a.page] };
    case 'popped': {
      const i = f.pages.lastIndexOf(a.page);
      return i < 0 ? f : { ...f, pages: f.pages.slice(0, i) };
    }
    case 'pickPayee': {
      // What desktop's applyToNew fills in: only what is still blank, a category only where the account is on budget.
      // A category suggested for the payee before stays with the new payee, unless that payee has a category of its own.
      const p = a.payee;
      const known = p.id ? a.lists.payees.find((x) => x.id === p.id) : undefined;
      const own = known?.autoFillCategoryId
        ? a.lists.categories.find((c) => c.id === known.autoFillCategoryId)
        : undefined;
      // A payee set to never fill one in gets none, guessed or left from the payee before.
      const never = known?.categorization === 'none';
      const next: EntryForm = {
        ...f,
        payee: p,
        ...(f.payeeSuggested && { payeeSuggested: false }),
        ...(f.categoryGuess && (own || never) && { categoryId: '', categoryGuess: null }),
      };
      if (known && a.fresh && a.autofill.memo && !f.memo.trim() && known.autoFillMemo) next.memo = known.autoFillMemo;
      if (known && a.fresh && a.autofill.amount && !f.lines && !Number(f.amountText) && known.autoFillAmount) {
        next.amountText = String(Math.abs(known.autoFillAmount));
        if (f.kind !== 'transfer') next.kind = known.autoFillAmount > 0 ? 'in' : 'out';
      }
      const onBudget = a.lists.accounts.find((x) => x.id === f.accountId)?.onBudget !== false;
      if (next.categoryId || !a.autofill.category || !onBudget) return next;
      const usual = own;
      if (usual) {
        next.categoryId = usual.id;
        if (usual.income && turnsToInflow(next)) next.kind = 'in';
        return next;
      }
      // None of its own: a guess, never for a transfer or a split, marked Suggested on the form.
      const guess = f.kind === 'transfer' || f.lines || never ? null : guessCategory(p.name, a.lists, p.id);
      return guess ? { ...next, categoryId: guess.categoryId, categoryGuess: guess } : next;
    }
    case 'pickCategory':
      return {
        ...f,
        categoryId: a.categoryId,
        categoryGuess: null,
        kind: a.income && turnsToInflow(f) ? 'in' : f.kind,
      };
    case 'pickAccount':
      if (a.target) return { ...f, toAccountId: a.accountId };
      return {
        ...f,
        accountId: a.accountId,
        toAccountId: f.toAccountId === a.accountId ? '' : f.toAccountId,
        cleared: f.clearedSet ? f.cleared : Boolean(a.clears),
      };
    case 'split': {
      const blank = (categoryId: string): FormLine => ({
        id: null,
        categoryId,
        amountText: '',
        inflow: f.kind === 'in',
        memo: '',
      });
      // The Split page takes the Category page's place, so going back returns to the form.
      return {
        ...f,
        categoryGuess: null,
        lines: f.lines ?? [blank(f.categoryId), blank('')],
        pages: [...f.pages.filter((p) => p !== 'category'), 'split'],
      };
    }
    case 'unsplit':
      return { ...f, lines: null };
    case 'addLine':
      return f.lines
        ? { ...f, lines: [...f.lines, { id: null, categoryId: '', amountText: '', inflow: f.kind === 'in', memo: '' }] }
        : f;
    case 'removeLine':
      return f.lines ? { ...f, lines: f.lines.filter((_, i) => i !== a.index) } : f;
    case 'line':
      return f.lines ? { ...f, lines: f.lines.map((l, i) => (i === a.index ? { ...l, ...a.set } : l)) } : f;
    case 'editLineCategory':
      return { ...f, lineIndex: a.index, padOpen: false, showCalendar: false, pages: [...f.pages, 'lineCategory'] };
    case 'pickLineCategory':
      return f.lines
        ? {
            ...f,
            lines: f.lines.map((l, i) =>
              i === f.lineIndex ? { ...l, categoryId: a.categoryId, inflow: a.income || l.inflow } : l,
            ),
          }
        : f;
    case 'editLinePayee':
      return { ...f, lineIndex: a.index, padOpen: false, showCalendar: false, pages: [...f.pages, 'linePayee'] };
    case 'pickLinePayee':
      return f.lines ? { ...f, lines: f.lines.map((l, i) => (i === f.lineIndex ? { ...l, payee: a.payee } : l)) } : f;
    case 'editLineTo':
      return { ...f, lineIndex: a.index, padOpen: false, showCalendar: false, pages: [...f.pages, 'lineTo'] };
    case 'pickLineTo':
      return f.lines
        ? {
            ...f,
            lines: f.lines.map((l, i) =>
              i === f.lineIndex
                ? { ...l, transferTo: a.accountId, categoryId: a.keepsCategory ? l.categoryId : '' }
                : l,
            ),
          }
        : f;
    case 'confirmDelete':
      return { ...f, confirmDelete: a.open };
    case 'confirmNoCategory':
      // The pad folds away so the question can be read.
      return { ...f, confirmNoCategory: a.open, padOpen: a.open ? false : f.padOpen };
    case 'confirmReconciled':
      return { ...f, confirmReconciled: a.open, padOpen: a.open ? false : f.padOpen };
  }
}

/** The form as engine/edit takes a transaction. A transfer leaves its lines behind; a split is never a transfer. */
function inputOf(f: EntryForm, amount: number, lists: Lists): TransactionInput {
  const sign = f.kind === 'in' ? 1 : -1;
  return {
    accountId: f.accountId,
    transferTo: f.kind === 'transfer' ? f.toAccountId : null,
    date: f.date,
    amount: amount * sign,
    payee: f.payee,
    categoryId: f.categoryId || null,
    memo: f.memo,
    checkNumber: f.checkNumber,
    cleared: f.cleared,
    flag: f.flag || null,
    lines:
      f.kind !== 'transfer' && f.lines
        ? f.lines.map((l) => ({
            id: l.id,
            categoryId: l.categoryId || null,
            amount: lineAmount(l, lists),
            memo: l.memo,
            transferTo: l.transferTo || null,
            ...(l.payee !== undefined && { payee: l.payee }),
          }))
        : null,
    wasSplit: f.wasSplit,
  };
}

/** A line's amount as typed, signed by its own direction: null while blank, NaN when it isn't an amount. */
const lineAmount = (l: FormLine, lists: Pick<Lists, 'currency'>) =>
  l.amountText.trim() === '' ? null : (typedAmount(l.amountText, lists.currency) ?? NaN) * (l.inflow ? 1 : -1);

/** What the form means for the budget: the accounts involved, whether a category is needed, and whether it can be saved. */
export function deriveEntry(f: EntryForm, lists: Lists) {
  const account = lists.accounts.find((a) => a.id === f.accountId);
  const transferTo =
    f.kind === 'transfer' ? lists.accounts.find((a) => a.id === f.toAccountId && a.id !== f.accountId) : undefined;
  const needsCategory =
    f.kind === 'transfer'
      ? Boolean(transferTo) && needsCategoryFor(f.accountId, transferTo?.id ?? null, lists)
      : needsCategoryFor(f.accountId, null, lists);
  const category = lists.categories.find((c) => c.id === f.categoryId);
  const amount = typedAmount(f.amountText, onPad(lists.currency)) ?? NaN;
  const split = f.kind !== 'transfer' && f.lines ? splitOf(f.lines, f.kind === 'in' ? amount : -amount, lists) : null;
  const made = transactionDraft(inputOf(f, amount, lists), lists);
  const valid = !('problem' in made);
  /** Save asks before saving a transaction the budget needs a category for without one. A split's lines carry its categories. */
  const missingCategory = needsCategory && !category && !split;
  return {
    account,
    transferTo,
    needsCategory,
    category,
    missingCategory,
    amount,
    valid,
    split,
    draft: 'draft' in made ? made.draft : null,
  };
}

/**
 * A split's lines against its amount (`total`, negative for money out): what each line comes to, and what is left to
 * assign. One blank line takes what is left, so a split of two needs only one amount typed (engine/edit's splitOf).
 */
export function splitOf(lines: FormLine[], total: number, lists: Pick<Lists, 'currency'>): Split {
  return engineSplitOf(
    total,
    lines.map((l) => lineAmount(l, lists)),
    lists.currency,
  );
}

export type Derived = ReturnType<typeof deriveEntry>;

/**
 * The transaction the form describes, for adding it or for an edit of it (the budget keeps only what differs), as
 * engine/edit's transactionDraft makes it. Only for a form that can be saved (`valid`).
 */
export function draftOf(_f: EntryForm, d: Derived): Draft {
  if (!d.draft) throw new Error('The form can’t be saved yet.');
  return d.draft;
}
