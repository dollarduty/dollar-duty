// What each category's row says under its name (engine rowCaption, captionParts), the same on the phone and the desktop,
// against what new YNAB's own Plan page says for its example plan in November 2026 (test/fixtures/nynab/example-plan.json,
// read off app.ynab.com on 2026-11-26): overspent, what a target still needs and by when, funded, on track, fully spent.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { captionParts, rowCaption } from '../../src/engine/budget/plan';
import { readBudget } from '../../src/engine/budget/view/view';
import { parseTarget, type Target } from '../../src/engine/core/targets';
import { nynabToBudget, parseNynab } from '../../src/engine/import';

const source = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/example-plan.json'), 'utf8'));
const made = nynabToBudget(source, { currencyLocale: 'en_US', dateLocale: 'en_US' }, '2026-11-21', 'nynab');
const targets: Record<string, Target> = {};
for (const [id, v] of Object.entries(made.targets)) {
  const t = parseTarget(v);
  if (t) targets[id] = t;
}
const view = readBudget(made.entities, undefined, {}, '2026-11', 'nynab', targets);
const november = view.months.find((m) => m.month === '2026-11');

function captionOf(name: string): string {
  const group = view.groups.find((g) => g.categories.some((c) => c.name === name));
  const c = group?.categories.find((x) => x.name === name);
  if (!c || !november) throw new Error(`no category ${name}`);
  const caption = rowCaption(november.categories[c.id], november.targets?.[c.id], view.currency, group?.debt);
  return caption
    ? captionParts(caption)
        .map((p) => (typeof p === 'number' ? view.currency.format(p) : p))
        .join('')
    : '';
}

describe('a category row’s caption', () => {
  it('says what YNAB’s Plan page says, row by row', () => {
    const ynab: [string, string][] = [
      ['Pet Care', 'Fully Spent'],
      ['Kids Activities', ''],
      ['G11 DD Loan', '$50.00 more needed by the 30th'],
      ['G10 Weekly set aside', '$50.00 more needed this month'],
      ['G9 Yearly refill', 'On Track'],
      ['G8 Every 3 months', '$75.00 needed this month'],
      ['G6 Savings builder', 'On Track'],
      ['G5 Monthly set aside', 'Funded · Spent $40.00 of $150.00'],
      ['G4 Monthly refill', 'Funded · Spent $120.00 of $250.00'],
      ['G3 Weekly refill', '$70.00 more needed this month'],
      ['G2 Monthly refill by 15th', '$50.00 more needed this month'],
      ['G1 Yearly insurance', 'On Track'],
      ['T24-receiver', 'Spent $5.00 of $20.00'],
      ['T-E1-X', 'Overspent · $100.00 of $0.00'],
      ['T20-two-cards', 'Overspent · $60.00 of $40.00'],
      ['T18-cover-same-month', 'Fully Spent'],
      ['Subscriptions', '$29.51 more needed by the 30th'],
      ['Insurance', 'On Track · Spent $150.00 of $600.00'],
      ['🏠 Rent/Mortgage', 'Spent $1,450.00 of $1,603.30'],
      ['Home Repairs', '$2,000.00 needed eventually'],
      ['Car Maintenance', 'Funded'],
      ['🛒 Groceries', 'Funded · Spent $195.67 of $400.00'],
      ['😌 Emergency fund', '$1,000.00 needed eventually'],
      ['Christmas', 'On Track'],
      ['Gifts', '$300.00 more needed eventually'],
      ['Coffee', 'Funded · Spent $4.75 of $24.75'],
      ['🍽️ Dining out', '$20.00 more needed by the 30th'],
      ['Miscellaneous', 'Fully Spent'],
      // A card's payment category says nothing, as YNAB's doesn't.
      ['DD E3 card', ''],
      ['Visa Credit Card', ''],
    ];
    expect(ynab.map(([name]) => [name, captionOf(name)])).toEqual(ynab);
  });

  it('says only Overspent for a balance that came in below zero with nothing spent this month', () => {
    expect(rowCaption([0, 0, -30], undefined, view.currency)).toEqual({
      kind: 'status',
      text: 'Overspent',
      spent: 0,
      of: 0,
    });
  });
});
