// What a new transaction dated ahead is told about waiting for its day as a one-time schedule, the same on the phone and
// on desktop (engine/edit's oneTime says when).
import type { Currency } from '../budget/model';

/** Under a one-time schedule: when it reaches the register. */
export const waitsUntil = (date: string, currency: Pick<Currency, 'longDate'>) =>
  `Enters the register on ${currency.longDate(date)}. Until then your balances don’t change.`;

const COUNTS_NOW = 'Changes your balances now.';
/** Under one entered now, though its day is ahead: `how` says how to make it wait. */
export const countsNow = (how: string) => `${COUNTS_NOW} ${how}`;

/** The toast after an edit dates a saved transaction ahead, and its button (engine/budget's scheduleOffer). */
export const DATED_AHEAD = {
  words: (losesCheck: boolean) => (losesCheck ? `${COUNTS_NOW} ${NO_CHECK_NUMBER}` : COUNTS_NOW),
  schedule: 'Schedule',
};
/** How long it stays: long enough to read and answer. Move to scheduled transactions is there after. */
export const DATED_AHEAD_MS = 10_000;

/** A schedule has no Check column in YNAB 4. */
export const NO_CHECK_NUMBER = 'A scheduled transaction can’t keep its check number.';
