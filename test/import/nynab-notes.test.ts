// A new-YNAB category's note comes across as the category's own note, hidden categories' too. A card
// payment category's needs that category, which only new YNAB's rules have; on YNAB 4's it is reported left out. A fresh
// start, which goes through the same importer, keeps the notes of categories and groups.
import { describe, expect, it } from 'vitest';
import { freshStart } from '../../src/engine/budget/session/fresh-start';
import { readBudget } from '../../src/engine/budget/view/view';
import { nynabToBudget } from '../../src/engine/import';
import { budget } from './household';

const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };
const TODAY = '2026-02-15';
const NOTES: Record<string, string> = {
  'c-rent': '  Due on the 1st\nMade-up landlord ',
  'c-phone': 'Family plan',
  'c-games': 'عيد 🎮',
  'c-card': 'Pay in full',
};

function noted(rules: 'ynab4' | 'nynab') {
  const b = budget();
  // The household's months don't add up as new YNAB's would, which new YNAB's rules refuse.
  if (rules === 'nynab') b.months = [];
  for (const c of b.categories) c.note = NOTES[c.id] ?? (c.id === 'c-old' ? 'Deleted' : '  ');
  return nynabToBudget(b, FORMATS, TODAY, rules);
}

type Entities = ReturnType<typeof noted>['entities'];
const notesIn = (entities: Entities, rules: 'ynab4' | 'nynab') => {
  const v = readBudget(entities, undefined, {}, '2026-02', rules);
  const rows = [...v.groups.flatMap((g) => [g, ...g.categories]), ...v.hiddenCategories];
  return Object.fromEntries(rows.flatMap((c) => (c.note ? [[c.name, c.note]] : [])));
};

const OWN = {
  Rent: 'Due on the 1st\nMade-up landlord',
  'Bills- Monthly: Phone': 'Family plan',
  'Fun: Games': 'عيد 🎮',
};

describe('category notes on import', () => {
  it('come across on YNAB4’s rules, a card payment category’s reported left out', () => {
    const made = noted('ynab4');
    expect(made.report.ok).toBe(true);
    expect(notesIn(made.entities, 'ynab4')).toEqual(OWN);
    expect(made.report.dropped.filter((d) => d.startsWith('Notes'))).toEqual([
      'Notes of 1 credit card payment category: they need nYNAB’s numbers.',
    ]);
  });

  it('come across on nYNAB’s rules, the card payment category’s too', () => {
    const made = noted('nynab');
    expect(made.report.problems).toEqual([]);
    expect(notesIn(made.entities, 'nynab')).toEqual({ ...OWN, Card: 'Pay in full' });
    expect(made.report.dropped.join(' ')).not.toMatch(/Notes/);
  });

  it.each(['ynab4', 'nynab'] as const)('are kept by a fresh start, a group’s too (%s rules)', (rules) => {
    const { entities } = noted(rules);
    for (const e of entities.values())
      if (e.entityType === 'masterCategory' && e.name === 'Bills- Monthly') e.note = 'From checking';
    const before = notesIn(entities, rules);
    expect(before).toMatchObject({ ...OWN, 'Bills- Monthly': 'From checking' });
    const plan = freshStart(entities.values(), { name: 'Fresh', today: TODAY, rules, targets: {} });
    expect(plan.left.join(' ')).not.toMatch(/note/);
    expect(notesIn(nynabToBudget(plan.budget, plan.formats, TODAY, rules).entities, rules)).toEqual(before);
  });
});
