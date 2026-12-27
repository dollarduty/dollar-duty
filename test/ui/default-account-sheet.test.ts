// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import '../support/dom';
import type { BudgetView } from '../../src/engine/budget/session';
import { openSettings } from '../support/settings';
import { openTestBudget, phoneBudgetChoices } from '../support/provider';

const HOME = '/YNAB/Home~11111111.ynab4';
const accounts = [
  { id: 'CHK', name: 'Checking' },
  { id: 'VISA', name: 'Visa' },
] as unknown as BudgetView['accounts'];

describe('the Default Account page', () => {
  it('chooses the account for the open budget, and it is the one the row names', async () => {
    openTestBudget(HOME);
    const settings = await openSettings({ path: HOME, accounts });
    await settings.tap('Default Account');
    await settings.tap('Visa');
    expect(phoneBudgetChoices().defaultAccounts[HOME]).toBe('VISA');
    await settings.close();
  });

  it('“Last Used” clears the choice for this budget only', async () => {
    openTestBudget(HOME);
    const settings = await openSettings({ path: HOME, accounts });
    await settings.tap('Default Account');
    await settings.tap('Visa');
    await settings.tap('Last Used');
    expect(phoneBudgetChoices().defaultAccounts[HOME]).toBeUndefined();
    await settings.close();
  });

  it('leaves the choice for other budgets as it was', async () => {
    const other = '/YNAB/Other~AAAAAAAA.ynab4';
    openTestBudget(HOME);
    const settings = await openSettings({ path: HOME, accounts });
    await settings.tap('Default Account');
    await settings.tap('Checking');
    expect(phoneBudgetChoices().defaultAccounts[other]).toBeUndefined();
    expect(phoneBudgetChoices().defaultAccounts[HOME]).toBe('CHK');
    await settings.close();
  });
});
