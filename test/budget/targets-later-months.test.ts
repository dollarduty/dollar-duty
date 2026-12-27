// Targets in months not begun, a card paid off by a date and a card with no target, against new YNAB's own screen for the
// DD Eval plan (test/fixtures/nynab/dd-eval-plan.json), read on app.ynab.com on 2026-12-22. The screen, not the API: the
// API says Pet Care needs nothing in January, where the screen asks for $50.00.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { autoAssignInputs, autoAssignOption, cardsOwe, passesFilter } from '../../src/engine/budget/plan';
import { barParts } from '../../src/engine/budget/plan/progress';
import { barWeeks, barWords, captionParts, describeTarget, rowCaption } from '../../src/engine/budget/plan/targets';
import { readBudget } from '../../src/engine/budget/view/view';
import type { Rules } from '../../src/engine/core/math';
import { parseTarget, type Target } from '../../src/engine/core/targets';
import { nynabToBudget, parseNynab } from '../../src/engine/import';
import { pillState, pillTip } from '../../src/desktop/model/pill';

const source = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/dd-eval-plan.json'), 'utf8'));
const made = nynabToBudget(source, { currencyLocale: 'en_US', dateLocale: 'en_US' }, '2026-12-22', 'nynab');
const targets: Record<string, Target> = {};
for (const [id, v] of Object.entries(made.targets)) {
  const t = parseTarget(v);
  if (t) targets[id] = t;
}
const viewOn = (rules: Rules, month = '2026-12') => readBudget(made.entities, undefined, {}, month, rules, targets);
const view = viewOn('nynab');
const f = view.currency.format;
const all = view.groups.flatMap((g) => g.categories.map((c) => ({ ...c, debt: g.debt })));

function at(name: string, month: string, v = view) {
  const c = all.find((x) => x.name.endsWith(name));
  const m = v.months.find((x) => x.month === month);
  if (!c || !m) throw new Error(`no ${name} in ${month}`);
  return { id: c.id, m, cell: m.categories[c.id], target: m.targets?.[c.id], debt: c.debt };
}
function caption(name: string, month: string, v = view) {
  const { id, m, cell, target, debt } = at(name, month, v);
  const said = rowCaption(cell, target, v.currency, debt, m.bills?.[id]);
  return said
    ? captionParts(said)
        .map((p) => (typeof p === 'number' ? f(p) : p))
        .join('')
    : '';
}
const underfunded = (month: string, ids?: string[]) => {
  const inputs = autoAssignInputs(view, month);
  return autoAssignOption('underfunded', ids ? { ...inputs, categoryIds: ids } : inputs, !ids).figure;
};

describe('a “Refill up to” target in a month not begun', () => {
  it('counts nothing left over, week by week or month by month, as YNAB’s rows say', () => {
    const ynab: [string, string, string][] = [
      ['Pet Care', '2027-01', '$50.00 needed by the 31st'],
      ['Pet Care', '2027-02', '$50.00 needed by the 28th'],
      ['Health & Personal Care', '2027-01', '$35.00 needed by the 31st'],
      ['Health & Personal Care', '2027-02', '$35.00 needed by the 28th'],
      ['Groceries', '2027-01', 'Funded'],
      ['Groceries', '2027-02', '$550.00 more needed by the 15th'],
      ['Transportation', '2027-01', 'Funded'],
      ['Transportation', '2027-02', '$140.00 needed this month'],
      ['Entertainment', '2027-01', 'Funded'],
      ['Entertainment', '2027-02', '$60.00 needed this month'],
    ];
    expect(ynab.map(([name, month]) => [name, month, caption(name, month)])).toEqual(ynab);
    // YNAB's Target card for Pet Care in January: 0%, Needed This Month $50.00, Funded $0.00, To Go $50.00.
    expect(at('Pet Care', '2027-01').target).toMatchObject({
      need: 50,
      funded: 0,
      left: 50,
      percent: 0,
      state: 'underfunded',
    });
  });

  it('still counts it in the month we are in, once that month begins, and for a yearly one', () => {
    expect(caption('Health & Personal Care', '2026-12')).toBe('$17.50 more needed by the 31st');
    expect(at('Pet Care', '2026-12').target?.state).not.toBe('underfunded');
    expect(at('Pet Care', '2027-01', viewOn('nynab', '2027-01')).target?.underfunded).toBe(0);
    expect(at('Car Insurance & Registration', '2027-01').target?.underfunded).toBe(69.8);
    expect(at('Car Insurance & Registration', '2027-02').target?.underfunded).toBe(77.56);
  });
});

describe('a card to pay off by a date', () => {
  it('asks each month for its share of what the card owes, as YNAB does', () => {
    expect(['2026-12', '2027-01', '2027-02', '2027-03'].map((m) => at('Everyday Card', m).target?.underfunded)).toEqual(
      [0, 54.17, 59.1, 65],
    );
    // Its Target card in January: 31%, Available for Payment $191.10, To Go $650.00.
    expect(at('Everyday Card', '2027-01').target).toMatchObject({ left: 650, percent: 31, state: 'underfunded' });
    expect(describeTarget(targets[at('Everyday Card', '2027-01').id], f, (m) => m)).toBe(
      'Pay off the balance by 2027-12',
    );
  });

  it('is filled by its share alone, and is no Underfunded card while on track', () => {
    const { id, cell, target } = at('Everyday Card', '2026-12');
    expect(underfunded('2027-01', [id])).toBe(54.17);
    expect(passesFilter('underfunded', cell, view.currency, target, cardsOwe(view.accounts)[id])).toBe(false);
  });
});

describe('a card with no target', () => {
  const pill = (name: string, month: string, v = view) => {
    const { id, m, cell, target } = at(name, month, v);
    return pillState(v.currency, cell[2], false, target, m.cardShort?.[id]).under;
  };

  it('has a yellow pill while it owes more than is set aside, from the month we are in on', () => {
    expect(['2026-11', '2026-12', '2027-01', '2027-02'].map((m) => pill('Line of Credit', m))).toEqual([
      false,
      true,
      true,
      true,
    ]);
    expect(['2026-11', '2026-12', '2027-01', '2027-02'].map((m) => pill('Everyday Card', m))).toEqual([
      false,
      false,
      true,
      true,
    ]);
    const { id, m, cell } = at('Line of Credit', '2027-01');
    expect(pillTip(view.currency, cell[2], false, false, undefined, false, m.cardShort?.[id])).toEqual([
      'The card owes $400.00 more than this holds',
    ]);
  });
});

it('comes to YNAB’s Underfunded for the month, scheduled bills and all', () => {
  expect(underfunded('2026-12')).toBe(1153.5);
  // With $240.00 for Annual Medical: $480.00 scheduled on the 15th, $240.00 there.
  expect(underfunded('2027-01')).toBe(2155.97);
  // With $180.00 for "Stuff I forgot to plan for", scheduled on the 15th.
  expect(underfunded('2027-02')).toBe(5576.66);
});

it('changes nothing on YNAB4’s rules', () => {
  const old = viewOn('ynab4');
  expect(at('Pet Care', '2027-01', old).target?.state).not.toBe('underfunded');
  expect(at('Everyday Card', '2027-01', old).target).toBeUndefined();
  expect(old.months.some((m) => m.cardShort || m.bills)).toBe(false);
});

describe('scheduled bills a category can’t cover yet', () => {
  it('are those YNAB marks with its calendar, month by month, a card’s payment among them', () => {
    const marked = (month: string) =>
      all
        .filter((c) => at(c.name, month).m.bills?.[c.id])
        .map((c) => [c.name.replace(/^\P{L}+/u, ''), at(c.name, month).m.bills?.[c.id]]);
    expect(marked('2026-12')).toEqual([]);
    const card = ['Travel Rewards Card', { due: 650, short: 235.98 }];
    expect(marked('2027-01').sort()).toEqual([['Annual Medical', { due: 480, short: 240 }], card]);
    expect(marked('2027-02').sort()).toEqual([['Stuff I forgot to plan for', { due: 180, short: 180 }], card]);
  });

  it('are asked for in the pill, the caption, the filter and Auto-Assign, with a target’s share counting towards them', () => {
    const a = at('Annual Medical', '2027-01');
    expect(pillTip(view.currency, a.cell[2], false, false, a.target, false, undefined, a.m.bills?.[a.id])).toEqual([
      '$480.00 is scheduled this month: $240.00 more needed to cover it',
    ]);
    expect(caption('Annual Medical', '2027-01')).toBe('$240.00 more needed for scheduled bills');
    expect(passesFilter('underfunded', a.cell, view.currency, a.target, undefined, a.m.bills?.[a.id]?.short)).toBe(
      true,
    );
    expect(underfunded('2027-01', [a.id])).toBe(240);
    // YNAB: "You have -$650.00 in upcoming transactions. Assign $650.00 more", its target's $650.00, not that and the $235.98.
    const card = at('Travel Rewards Card', '2027-01');
    expect(underfunded('2027-01', [card.id])).toBe(650);
    expect(
      pillTip(view.currency, card.cell[2], false, false, card.target, false, undefined, card.m.bills?.[card.id]),
    ).toEqual(['$650.00 is scheduled this month: $650.00 more needed to cover it']);
  });
});

describe('a row, as YNAB draws it', () => {
  it('says “more” once anything counts towards the target, though nothing is assigned this month', () => {
    expect(caption('Car Insurance & Registration', '2027-01')).toBe('$69.80 more needed this month');
    expect(caption('Car Replacement', '2027-01')).toBe('$275.00 more needed this month');
    expect(caption('House Down Payment', '2027-01')).toBe('$352.00 more needed by the 31st');
  });

  it('says what was spent under a snoozed target', () => {
    expect(caption('Groceries', '2026-12')).toBe('Snoozed · Spent $706.64 of $739.00');
  });

  it('is marked off where YNAB’s bar is', () => {
    const marks = (name: string, month: string) => {
      const { cell, target } = at(name, month);
      const b = barParts(cell, target, view.currency);
      return { at: barWeeks(b).map((x) => Math.round(x * 100)), full: Math.round((b.available / b.whole) * 100) };
    };
    // Five weeks alike in January, four in February with nothing counted.
    expect(marks('Transportation', '2027-01')).toEqual({ at: [20, 40, 60, 80], full: 100 });
    expect(marks('Entertainment', '2027-02')).toEqual({ at: [25, 50, 75], full: 0 });
    // What was left over, then the month's own amount: 10 of 222, 56 of 222, 111 of 222 pixels.
    expect(marks('Utilities', '2027-01').at).toEqual([4]);
    expect(marks('Subscriptions', '2027-01')).toEqual({ at: [25], full: 25 });
    expect(marks('Student Loan', '2027-02')).toEqual({ at: [50], full: 50 });
    // Pet Care's $68.30 left over doesn't count towards January's $50.00: an empty bar, whose words still say it.
    expect(marks('Pet Care', '2027-01')).toEqual({ at: [], full: 0 });
    const { cell, target } = at('Pet Care', '2027-01');
    expect(barWords(barParts(cell, target, view.currency), target, view.currency)).toBe(
      '$68.30 left · $50.00 needed by the 31st',
    );
    expect(marks('Groceries', '2027-02').full).toBe(27);
  });
});
