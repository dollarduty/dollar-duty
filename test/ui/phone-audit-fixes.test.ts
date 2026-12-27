// @vitest-environment happy-dom
// Small faults the phone audit of December 2026 found.
import '../support/dom';
import { createElement } from 'react';
import { expect, it } from 'vitest';
import { currencyOf } from '../../src/engine/budget/model';
import type { Report } from '../../src/engine/budget/reports';
import { datesLabel, reportPresets } from '../../src/engine/budget/reports/date-presets';
import { reportTakeaway } from '../../src/engine/words/reports';
import { RangeBar } from '../../src/ui/tabs/reports/spending-page';
import { act, render } from '../support/render';

const usd = currencyOf('en_US', 'USD', 'en_US');

it('shows the span tapped as chosen where several are the same months', async () => {
  const months = ['2026-09', '2026-10', '2026-11', '2026-12'];
  const presets = reportPresets(months, '2026-12-23');
  const root = document.createElement('div');
  document.body.append(root);
  let filter: { from: string; to: string; label?: string; accounts: null; categories: null; payees: null } = {
    from: '2026-09',
    to: '2026-12',
    accounts: null,
    categories: null,
    payees: null,
  };
  const draw = () =>
    act(() =>
      render(
        createElement(RangeBar, {
          filter,
          presets,
          months,
          title: '',
          onRange: (r) => {
            filter = { ...filter, ...r };
          },
          onDates: () => {},
        }),
        root,
      ),
    );
  const chosen = () => [...root.querySelectorAll('[role=radio][aria-checked=true]')].map((b) => b.textContent);
  await draw();
  expect(chosen()).toEqual(['6M']);
  for (const span of ['12M', 'YTD', 'All', '1M', '6M']) {
    await act(() =>
      [...root.querySelectorAll<HTMLElement>('[role=radio]')].find((b) => b.textContent === span)?.click(),
    );
    await draw();
    expect(chosen()).toEqual([span]);
  }
  expect(datesLabel({ from: '2026-09', to: '2026-12', label: 'All Dates' }, presets, 'en_US')).toBe('All Dates');
  render(null, root);
  root.remove();
});

it('says the average the report itself shows: the total over its months, not rounded averages added up', () => {
  const net = { kind: 'total', label: 'Net Income', values: [100, 100, 100.1], total: 300.1, average: 100.05 };
  const report = {
    kind: 'income-expense',
    months: ['2026-01', '2026-02', '2026-03'],
    rows: [net],
  } as unknown as Report;
  const said = (r: Report) =>
    reportTakeaway(r, '2026-04-01', (m) => m)
      ?.map((p) => (typeof p === 'string' ? p : usd.format(p.amount)))
      .join('');
  expect(said(report)).toBe('On average, you make $100.03 a month more than you spend.');
  // Half a cent goes up, as the report's own figure does.
  const half = { ...report, months: ['1', '2', '3', '4'], rows: [{ ...net, total: 16701.42 }] } as unknown as Report;
  expect(said(half)).toBe(`On average, you make ${usd.format(16701.42 / 4)} a month more than you spend.`);
  expect(said(half)).toContain('$4,175.36');
});
