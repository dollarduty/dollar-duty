// @vitest-environment happy-dom
// The phone's Scheduled list (src/ui/sheets/entry/scheduled-section.tsx) signs a transfer for the register it sits in:
// money out in the sending account, money in in the receiving one, as the desktop rows do (desktop/model/scheduled.ts).
import '../support/dom';
import { render } from '../support/render';
import { createElement } from 'react';
import { expect, it } from 'vitest';
import type { Currency, Scheduled } from '../../src/engine/budget/model';
import { ScheduledSection } from '../../src/ui/sheets/entry/scheduled-section';

const transfer = {
  id: 'S2',
  accountId: 'CHK',
  transferAccountId: 'SAV',
  accountName: 'Checking',
  date: '2026-12-05',
  frequency: 'Weekly',
  amount: -100,
  payee: 'Transfer : Savings',
  category: '',
  memo: '',
  flag: null,
} as unknown as Scheduled;
const currency = { sign: (n: number) => Math.sign(n), date: (d: string) => d } as unknown as Currency;

function shown(accountId: string) {
  document.body.innerHTML = '<div id="app"></div>';
  // The group starts folded on the phone; its rows are drawn unfolded.
  localStorage.setItem('dd.phone.scheduledFolded', '0');
  render(
    createElement(ScheduledSection, {
      items: [transfer],
      currency,
      money: String,
      today: '2026-11-19',
      accountId,
      onOpen: () => {},
    }),
    document.getElementById('app')!,
  );
  const amount = document.querySelector('.scheduled-row .amount')!;
  return { text: amount.textContent, inflow: amount.classList.contains('inflow') };
}

it('shows a scheduled transfer as money out in the sending account and money in in the receiving one', () => {
  expect(shown('CHK')).toEqual({ text: '-100', inflow: false });
  expect(shown('SAV')).toEqual({ text: '100', inflow: true });
});
