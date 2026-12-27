// @vitest-environment happy-dom
// The desktop's budget table ends at its rows: no Total row, whatever is listed. (The month's totals are the
// inspector's: inspector-totals.test.ts.)
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import type { Budgets } from '../../src/engine/budget';
import { readBudget } from '../../src/engine/budget/view';
import { nynabToBudget, parseNynab } from '../../src/engine/import';
import type { Device } from '../../src/engine/prefs/device';
import { CategoryTable } from '../../src/desktop/budget/CategoryTable';
import { DesktopProvider } from '../../src/desktop/data/context';

const source = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/example-plan.json'), 'utf8'));

let host: HTMLElement;
afterEach(async () => {
  await act(() => render(null, host));
  host.remove();
});

it('has no row of totals after the hidden categories', async () => {
  const view = readBudget(nynabToBudget(source, { currencyLocale: 'en_US', dateLocale: 'en_US' }, '2026-11-21', 'nynab').entities, undefined, {}, '2026-11', 'nynab');
  const open = { view: () => view };
  const budgets = { opened: () => open, watch: () => () => {} } as unknown as Budgets;
  const props = { rules: view.rules, thisMonth: '2026-11', groups: [], uncategorized: false, hidden: view.hiddenCategories, months: view.months, figure: 100, names: 300, collapsed: new Set(), groupNames: [], monthHead: () => null };
  host = document.body.appendChild(document.createElement('div'));
  await act(() => render(createElement(DesktopProvider, { budgets, device: {} as Device, children: createElement(CategoryTable, props as never) }), host));
  const rows = [...host.querySelectorAll('table.dd-budget > :not(thead) > tr')];
  expect(rows.at(-1)?.textContent).toMatch(/hidden/i);
  expect(rows.filter((r) => /^Total/.test(r.textContent ?? ''))).toEqual([]);
});
