// @vitest-environment happy-dom
// Settings > Calculator Keys: on, every number pad has + − × ÷ =; off (the default), the pads show three wide digit
// columns with Delete, 0 and Done along the bottom. The setting is kept on the phone.
import '../support/dom';
import { afterEach, describe, expect, it } from 'vitest';
import { act } from '../support/render';
import { currencyOf } from '../../src/engine/core/currency';
import { defaultPrefs } from '../../src/engine/prefs';
import { openEntry } from '../support/entry-sheet';
import { openSettings } from '../support/settings';
import { clearPhone, phonePrefs, setPhonePrefs } from '../support/provider';

const lists = {
  accounts: [
    {
      id: 'CHK',
      name: 'Checking',
      onBudget: true,
      type: 'Checking',
      note: '',
      hidden: false,
      deletable: false,
      cleared: 0,
      uncleared: 0,
      balance: 0,
      reconciled: 0,
      lastReconciled: null,
      nextCheckNumber: 1,
      toReconcile: [],
      transactions: [],
      more: false,
    },
  ],
  categories: [],
  payees: [],
  currency: currencyOf('en_US', null, 'en_US'),
  months: [],
  today: '2026-10-22',
  newTransactionAccount: 'CHK',
};

const OPERATORS = ['+', '−', '×', '÷', '='];
/** The labels of the pad's keys. */
const padKeys = () =>
  [...document.querySelectorAll<HTMLElement>('.keys button')].map(
    (b) => b.getAttribute('aria-label') ?? b.textContent?.trim(),
  );

afterEach(() => clearPhone());

describe('Calculator Keys', () => {
  it('starts off, so the digits get the pad’s full width', () => {
    expect(defaultPrefs('').mathKeys).toBe(false);
  });

  it('is a switch in Settings that the phone keeps', async () => {
    const settings = await openSettings();
    const row = [...settings.host.querySelectorAll('label.ios-row')].find((r) =>
      r.textContent?.includes('Calculator Keys'),
    );
    const input = row?.querySelector('input') as HTMLInputElement;
    expect(input.checked).toBe(false);
    await act(() => input.click());
    expect(phonePrefs().mathKeys).toBe(true);
    await settings.close();
  });

  it('on, the transaction pad has the maths keys', async () => {
    setPhonePrefs({ mathKeys: true });
    const open = await openEntry(lists);
    await open.tapAmount();
    expect(padKeys()).toEqual(expect.arrayContaining([...OPERATORS, 'back', 'Done']));
    await open.close();
  });

  it('off, the transaction pad has digits, Delete and Done only', async () => {
    setPhonePrefs({ mathKeys: false });
    const open = await openEntry(lists);
    await open.tapAmount();
    const keys = padKeys();
    for (const op of OPERATORS) expect(keys).not.toContain(op);
    // Row by row: Done keeps the bottom trailing corner it has with the maths keys, 0 stays under the 2.
    expect(keys).toEqual(['7', '8', '9', '4', '5', '6', '1', '2', '3', 'back', '0', 'Done']);
    expect(document.querySelector('.keys')?.classList.contains('plain')).toBe(true);
    await open.close();
  });
});
