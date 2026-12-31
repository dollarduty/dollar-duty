// Create New Budget's choices, shared by the phone's form and desktop's: the formats YNAB 4 offers, and the last choices kept on this device (the first time, the device's language picks them).
import type { BudgetType, NewBudget } from '../budget/session';
import { desktopCulture, desktopCultureFor } from '../core/desktop-cultures';
import { lookOfCulture, readLook } from '../core/number-look';
import type { Rules } from '../core/math';
import type { Formats } from './formats';

/** What was chosen last time, kept on this device (`Device.settings`). */
export const NEW_BUDGET_CHOICES = {
  name: 'new-budget',
  // `rules` is named though unset, as only the keys named here are read back (engine/prefs).
  defaults: { type: '', currencyLocale: '', dateLocale: '', look: {}, rules: undefined } as {
    type: string;
    currencyLocale: string;
    dateLocale: string;
    look: Partial<Formats['look']>;
    rules?: string;
  },
};

export interface NewBudgetChoices extends Formats {
  type: BudgetType;
  /** Whose numbers, once the person has picked: until then the form shows Budgets.newBudgetRules's answer. */
  rules?: Rules;
}

/** The choices to start from: the last ones, when YNAB 4 still has them, else the culture nearest `language`. */
export function newBudgetChoices(
  saved: { type: string; currencyLocale: string; dateLocale: string; look?: unknown; rules?: string },
  language: string,
): NewBudgetChoices {
  const near = desktopCultureFor(language).name;
  const known = saved.currencyLocale !== '' && desktopCulture(saved.currencyLocale) !== undefined;
  const currencyLocale = known ? saved.currencyLocale : near;
  return {
    type: saved.type === 'Business' ? 'Business' : 'Personal',
    currencyLocale,
    look: (known && readLook(saved.look)) || lookOfCulture(currencyLocale),
    dateLocale: saved.dateLocale && desktopCulture(saved.dateLocale) ? saved.dateLocale : near,
    ...((saved.rules === 'ynab4' || saved.rules === 'nynab') && { rules: saved.rules }),
  };
}

/** The starter budget's name: it reads as theirs to change, rename or delete. */
export const STARTER_NAME = 'Example Budget';

/** The categories every budget made in the app starts with: the demo budget's, so it looks like the one on the landing page. */
export const STARTER_CATEGORIES: NonNullable<NewBudget['categories']> = [
  ['Bills', ['🏠 Rent/Mortgage', '📱 Phone & Internet', '⚡️ Utilities']],
  ['Needs', ['🛒 Groceries', '🚘 Transportation', '💆 Health & Personal Care', '😌 Emergency fund']],
  ['Wants', ['🍽️ Dining out', '🍿 Entertainment', '🏝️ Vacation', '❗️ Stuff I forgot to plan for']],
];

/** What New Budget makes: the name and formats chosen, on `rules`, with the categories every one starts with. */
export const newBudget = (name: string, formats: Formats, rules: Rules) => ({
  ...formats,
  type: 'Personal' as const,
  categories: STARTER_CATEGORIES,
  name,
  rules,
});

/** The budget made for someone who asked for one and has none (Budgets.start), so on YNAB 4's rules, as New Budget with no other budget. */
export const starterBudget = (saved: Parameters<typeof newBudgetChoices>[0], language: string) =>
  newBudget(STARTER_NAME, newBudgetChoices(saved, language), 'ynab4');
