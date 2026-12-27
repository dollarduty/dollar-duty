// What a budget an agent makes starts with, as the screens' New Budget makes it (engine/edit new-budget): the categories
// every budget starts with, and the formats money and dates are written in, from this computer's language unless a
// currency is named. Only what YNAB 4 offers, so desktop opens what is made. Whose rules its numbers follow is settled by
// Budgets.newBudgetRules, and making the budget itself is the host's (Budgets.create).
import type { NewBudget } from '../budget/session';
import { currencyCultureFor, desktopCultureFor } from '../core/desktop-cultures';
import { newBudgetChoices, STARTER_CATEGORIES } from '../edit';

export interface NewBudgetInput {
  /** The currency's ISO code ("INR", "USD"); this computer's own by default. */
  currency?: string;
  /** This computer's language and region ("en-IN"). */
  language: string;
}

export function newBudgetSettings(input: NewBudgetInput): NewBudget {
  const near = newBudgetChoices({ type: '', currencyLocale: '', dateLocale: '' }, input.language);
  const made = (currencyLocale: string): NewBudget => ({
    type: 'Personal',
    categories: STARTER_CATEGORIES,
    currencyLocale,
    dateLocale: near.dateLocale,
  });
  if (!input.currency) return made(near.currencyLocale);
  const iso = input.currency.trim().toUpperCase();
  // The computer's own format of that currency, else the date format's, else the currency's main one (as the form does).
  const culture = currencyCultureFor(iso, [desktopCultureFor(input.language).name, near.dateLocale]);
  if (!culture) throw new Error(`YNAB4 has no currency ${iso}.`);
  return made(culture.name);
}
