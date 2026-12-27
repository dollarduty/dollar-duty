// A target's editor, desktop's inspector (desktop/budget/Inspector.tsx) and the phone's category screen alike, as new YNAB's Target card offers it: how often (each week,
// month or year, every few months, once by a month, a balance, a monthly savings builder, a loan's payment), how much,
// "Set aside another" or "Refill up to", and when it is due. A form reads a target in and makes one, in the shape the
// import reads from YNAB's goal_* fields (core/targets.ts), so the maths checked against YNAB's figures applies to both.
// test/budget/target-form.test.ts
import { type Currency, isPayoff, type Target } from '../budget/model';
import { ordinal } from '../budget/plan';
import { typedAmount } from './amount';
import { editText } from './budget';

export type TargetEvery = 'week' | 'month' | 'months' | 'year' | 'once' | 'balance' | 'save' | 'debt' | 'payoff';

export interface TargetForm {
  every: TargetEvery;
  /** As typed. */
  amount: string;
  /** A weekly target's weekday, 0 Sunday … 6 Saturday. */
  weekday: number;
  /** "yyyy-mm", or '' for none. */
  due: string;
  /** The day of the month it is due by, or null for the end of the month. */
  day: number | null;
  /** How many months apart, for 'months'. */
  months: number;
  /** "Set aside another" (true) or "Refill up to" (false). */
  whole: boolean;
}

/** The choices, in the order the editor lists them; a loan's payment only for the loan's own category. */
export const EVERY: readonly (readonly [TargetEvery, string])[] = [
  ['week', 'Weekly'],
  ['month', 'Monthly'],
  ['months', 'Every few months'],
  ['year', 'Yearly'],
  ['once', 'By a date'],
  ['balance', 'Have a balance'],
  ['save', 'Monthly savings builder'],
];
export const DEBT_EVERY = ['debt', 'Loan payment'] as const;
export const PAYOFF_EVERY = ['payoff', 'Pay off the balance'] as const;
/** The choices for `t`: a loan's payment, and a card's payoff, only for a target that is one's already. */
export const everyFor = (t: Target | undefined): readonly (readonly [TargetEvery, string])[] =>
  t?.type === 'DEBT' ? [...EVERY, DEBT_EVERY] : t?.cardPayment ? [PAYOFF_EVERY, ...EVERY] : EVERY;

/** Whether the choice asks when it is due, and whether it must have an answer. */
export const dueAsked = (every: TargetEvery): 'needed' | 'optional' | null =>
  every === 'months' || every === 'year' || every === 'once' || every === 'payoff'
    ? 'needed'
    : every === 'balance' || every === 'month'
      ? 'optional'
      : null;
/** Whether the choice has an amount: a card's payoff asks for whatever the card owes. */
export const amountAsked = (every: TargetEvery): boolean => every !== 'payoff';
/** Whether the choice may be due by a day of the month. */
export const dayAsked = (every: TargetEvery): boolean =>
  every === 'month' || every === 'months' || every === 'year' || every === 'once';
/** The days it may be due by, as both editors list them. */
export const DAYS: readonly (readonly [number | null, string])[] = [
  [null, 'End of month'],
  ...Array.from({ length: 31 }, (_, i) => [i + 1, ordinal(i + 1)] as const),
];
/** Whether the choice offers "Set aside another" or "Refill up to". */
export const wholeAsked = (every: TargetEvery): boolean =>
  every === 'week' || every === 'month' || every === 'months' || every === 'year';

function everyOf(t: Target): Pick<TargetForm, 'every' | 'months'> {
  if (isPayoff(t)) return { every: 'payoff', months: 2 };
  if (t.type === 'TB' || t.type === 'TBD') return { every: 'balance', months: 2 };
  if (t.type === 'MF') return { every: 'save', months: 2 };
  if (t.type === 'DEBT') return { every: 'debt', months: 2 };
  if (t.cadence === 2) return { every: 'week', months: 2 };
  if (t.cadence === 1)
    return t.cadenceFrequency > 1 ? { every: 'months', months: t.cadenceFrequency } : { every: 'month', months: 2 };
  if (t.cadence >= 3 && t.cadence <= 12) return { every: 'months', months: t.cadence - 1 };
  if (t.cadence === 13 || t.cadence === 14) return { every: 'year', months: 2 };
  return { every: 'once', months: 2 };
}

/** The editor's fields for `t`, or for a new target. */
export function formOf(t: Target | undefined, currency: Pick<Currency, 'digits' | 'sign' | 'decimal'>): TargetForm {
  if (!t) return { every: 'month', amount: '', weekday: 0, due: '', day: null, months: 2, whole: true };
  return {
    ...everyOf(t),
    amount: editText(t.amount, currency),
    weekday: (t.cadence === 2 && t.day) || 0,
    due: t.targetMonth ?? '',
    day: t.cadence === 2 ? null : t.day,
    whole: t.wholeAmount,
  };
}

/**
 * The target the fields make, or what is missing. An edited target keeps when it was made, its snooze and its card payment mark; a new one is
 * made `today` ("yyyy-mm-dd"), as new YNAB records it, so a weekly one counts its first month's weeks from then.
 */
export function targetOf(
  f: TargetForm,
  before: Target | undefined,
  today: string,
  currency: Currency,
): Target | { problem: string } {
  const amount = f.amount.trim() ? typedAmount(f.amount, currency) : null;
  if (amountAsked(f.every) && (amount === null || currency.sign(amount) <= 0))
    return { problem: 'Type how much the target needs.' };
  const due = /^\d{4}-\d{2}$/.test(f.due) ? f.due : null;
  if (dueAsked(f.every) === 'needed' && !due) return { problem: 'Choose the month it is due.' };
  const base: Target = {
    type: 'NEED',
    amount: amount ?? 0,
    cadence: 0,
    cadenceFrequency: 1,
    day: dayAsked(f.every) ? f.day : null,
    wholeAmount: true,
    targetMonth: null,
    created: before?.created ?? today,
    snoozed: before?.snoozed ?? null,
    ...(before?.cardPayment && { cardPayment: true as const }),
  };
  const whole = wholeAsked(f.every) ? f.whole : true;
  switch (f.every) {
    case 'week':
      return { ...base, cadence: 2, day: f.weekday, wholeAmount: whole };
    case 'month':
      return { ...base, cadence: 1, targetMonth: due, wholeAmount: whole };
    case 'months':
      return {
        ...base,
        cadence: 1,
        cadenceFrequency: Math.max(2, Math.min(11, f.months)),
        targetMonth: due,
        wholeAmount: whole,
      };
    case 'year':
      return { ...base, cadence: 13, targetMonth: due, wholeAmount: whole };
    case 'once':
      return { ...base, targetMonth: due };
    case 'balance':
      return { ...base, type: due ? 'TBD' : 'TB', targetMonth: due };
    case 'payoff':
      return { ...base, type: 'TBD', amount: 0, targetMonth: due, cardPayment: true };
    case 'save':
      return { ...base, type: 'MF', cadence: 1 };
    case 'debt':
      return { ...base, type: 'DEBT', cadence: 1 };
  }
}
