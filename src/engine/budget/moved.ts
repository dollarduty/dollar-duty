// What a change did to the budget's figures, for the toast to show: each category whose Available moved, and Available to
// Budget, from what it was to what it is now. Read from the view before and after, so it says what the screen says.
// The month that counts is the first one whose figures moved: the month the change lands in. Later months only carry the
// same change forward.
import type { BudgetView } from './types';
import { toBudgetWord } from './money-words';

export interface Moved {
  /** The category's id; null for Available to Budget. */
  id: string | null;
  name: string;
  from: number;
  to: number;
}

/** Each month's figures, by month: every category's Available, and Available to Budget under the key ''. */
export type Figures = Map<string, Map<string, number>>;
const ATB = '';

export function figuresOf(view: Pick<BudgetView, 'months'>): Figures {
  const out: Figures = new Map();
  for (const m of view.months) {
    const row = new Map<string, number>([[ATB, m.availableToBudget]]);
    for (const [id, v] of Object.entries(m.categories)) row.set(id, v[2]);
    out.set(m.month, row);
  }
  return out;
}

/** What moved between `before` and `after`, categories in the budget's order and Available to Budget last; [] when nothing did. */
export function whatMoved(before: Figures, after: Pick<BudgetView, 'months' | 'categories' | 'hiddenCategories' | 'rules'>): Moved[] {
  const order = [...after.categories, ...after.hiddenCategories];
  const now = figuresOf(after);
  for (const m of after.months) {
    const was = before.get(m.month);
    const is = now.get(m.month);
    if (!was || !is) continue;
    // Under half a cent is no change: the figures are sums, and a sum can differ in its last bits without a change.
    const changed = (key: string) => Math.abs((is.get(key) ?? 0) - (was.get(key) ?? 0)) >= 0.005;
    const out: Moved[] = order
      .filter((c) => is.has(c.id) && changed(c.id))
      .map((c) => ({ id: c.id, name: c.name, from: was.get(c.id) ?? 0, to: is.get(c.id) ?? 0 }));
    if (changed(ATB)) {
      const to = is.get(ATB) ?? 0;
      out.push({ id: null, name: toBudgetWord(after.rules, to < 0), from: was.get(ATB) ?? 0, to });
    }
    if (out.length) return out;
  }
  return [];
}
