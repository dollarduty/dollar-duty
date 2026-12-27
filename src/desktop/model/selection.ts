// The categories picked on the budget page, as new YNAB picks them: a click on a name picks it alone, its checkbox adds or
// takes it away, a group's checkbox all of the group's at once. One picked, the inspector shows it; more, what they
// add up to (Inspector.tsx SelectionInspector). Kept in the order picked, so the first stays first.
import { type Currency, type Month, roundAmount } from '../../engine/budget/model';
import { groupTotals } from './budget-grid';

/** Every one of `ids` added (on) or taken away (off). */
export function withAll(picked: readonly string[], ids: readonly string[], on: boolean): string[] {
  if (!on) return picked.filter((p) => !ids.includes(p));
  return [...picked, ...ids.filter((id) => !picked.includes(id))];
}

/** A group's checkbox: ticked when all its categories are picked, mixed when some are. None to pick is unticked. */
export function groupState(picked: readonly string[], ids: readonly string[]): 'all' | 'some' | 'none' {
  const n = ids.filter((id) => picked.includes(id)).length;
  return n === 0 ? 'none' : n === ids.length ? 'all' : 'some';
}

/** Whether a group's checkbox, pressed, picks its categories: only when none are; mixed or ticked, it clears them. */
export function groupBoxPicks(state: 'all' | 'some' | 'none'): boolean {
  return state === 'none';
}

/**
 * Where a category is picked from: its name, its Budgeted figure, its Available pill, or a checkbox. Its menu's Target…
 * always opens the inspector, and takes the focus to it (BudgetPage inspect).
 */
export type PickedFrom = 'name' | 'figure' | 'available' | 'box';

/**
 * Whether picking from there opens a shut inspector. Only a click on the name opens it, since that asks to see
 * the category. A figure, the Available pill or a checkbox leaves it shut, so the page's width doesn't
 * change around the field or popover the click just opened (without this, docking the inspector on a figure's click
 * reflowed the columns under the field being typed in). When the inspector is open, it shows the row picked.
 */
export function picksOpenInspector(from: PickedFrom): boolean {
  return from === 'name';
}

/** What the picked categories add up to in `month`, each figure the engine's, added as a group's are (groupTotals). */
export function pickedTotals(month: Month, picked: readonly string[], currency: Pick<Currency, 'digits'>) {
  const t = groupTotals(month, { categories: picked.map((id) => ({ id })) as never }, currency);
  return { ...t, start: roundAmount(t.available - t.budgeted - t.activity, currency.digits) };
}
